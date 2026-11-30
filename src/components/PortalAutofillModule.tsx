import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Chrome,
  Copy,
  Download,
  Lock,
  RotateCcw,
  ShieldAlert,
  Square,
  Volume2,
  Zap,
} from 'lucide-react';
import { getUiStrings } from '../lib/i18n';
import { SUPPORTED_PORTALS } from '../lib/sampleForms';
import {
  playVoiceReply,
  stopActiveVoicePlayback,
  unlockVoicePlayback,
} from '../lib/voiceUtils';
import { downloadZipBundle } from '../lib/zipBuilder';
import type { ApplicantProfile, TrackedApplication } from '../types/voxformly';

interface PortalAutofillModuleProps {
  profile: ApplicantProfile;
  onCreateTrackedRecord: (
    app: Omit<TrackedApplication, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
}

const MANIFEST_JSON = `{
  "manifest_version": 3,
  "name": "VoxFormly Portal Autofill Assistant",
  "version": "1.1.0",
  "description": "Maps verified VoxFormly profile details onto live government portals after explicit user preview and confirmation.",
  "permissions": ["activeTab", "storage"],
  "host_permissions": [
    "https://*.gov.in/*",
    "https://*.nic.in/*",
    "https://*.ac.in/*"
  ],
  "action": {
    "default_popup": "popup.html"
  },
  "content_scripts": [
    {
      "matches": [
        "https://*.gov.in/*",
        "https://*.nic.in/*",
        "https://*.ac.in/*"
      ],
      "js": ["content.js"],
      "run_at": "document_idle"
    }
  ]
}`;

const POPUP_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>VoxFormly Autofill</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; width: 340px; margin: 0; padding: 14px; background: #faf9ff; color: #1e1b4b; }
    h1 { font-size: 16px; margin: 0 0 4px; color: #6d28d9; }
    p { font-size: 12px; color: #475569; margin: 0 0 10px; }
    textarea { width: 100%; box-sizing: border-box; height: 74px; border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; font-size: 11px; font-family: monospace; }
    button { width: 100%; margin-top: 8px; padding: 9px 12px; border: 0; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer; }
    .primary { background: #7c3aed; color: #fff; }
    .secondary { background: #fff; color: #1e1b4b; border: 1px solid #cbd5e1; }
    .fill { background: #059669; color: #fff; }
    #preview { margin-top: 10px; max-height: 180px; overflow-y: auto; font-size: 11px; }
    .row { background: #fff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px 8px; margin-bottom: 6px; }
    .status { margin-top: 8px; font-size: 11px; font-weight: 600; color: #4c1d95; }
  </style>
</head>
<body>
  <h1>VoxFormly Portal Autofill</h1>
  <p>Paste your VoxFormly Profile JSON once, scan this live portal tab, verify matched fields, then fill.</p>
  <textarea id="profileJson" placeholder="Paste Profile Sync JSON from VoxFormly..."></textarea>
  <button id="saveProfileBtn" class="secondary">1. Save Synced Profile</button>
  <button id="scanBtn" class="primary">2. Scan Current Page Fields</button>
  <div id="preview"></div>
  <button id="fillBtn" class="fill" style="display:none;">3. Confirm &amp; Autofill Matched Fields</button>
  <div id="status" class="status"></div>
  <script src="popup.js"></script>
</body>
</html>`;

const POPUP_JS = `const profileBox = document.getElementById('profileJson');
const statusEl = document.getElementById('status');
const previewEl = document.getElementById('preview');
const fillBtn = document.getElementById('fillBtn');

let lastMatched = [];

chrome.storage.local.get(['voxformlyProfile'], (res) => {
  if (res.voxformlyProfile) {
    profileBox.value = JSON.stringify(res.voxformlyProfile, null, 2);
    statusEl.textContent = 'Synced profile ready (' + (res.voxformlyProfile.fullName || 'Citizen') + ').';
  }
});

document.getElementById('saveProfileBtn').addEventListener('click', () => {
  try {
    const parsed = JSON.parse(profileBox.value);
    chrome.storage.local.set({ voxformlyProfile: parsed }, () => {
      statusEl.textContent = 'Profile saved locally in extension storage.';
    });
  } catch (e) {
    statusEl.textContent = 'Invalid JSON. Copy again from VoxFormly.';
  }
});

document.getElementById('scanBtn').addEventListener('click', async () => {
  previewEl.innerHTML = '';
  fillBtn.style.display = 'none';
  let profileData = null;
  try {
    profileData = JSON.parse(profileBox.value);
  } catch {
    statusEl.textContent = 'Paste your VoxFormly Profile JSON first.';
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) {
    statusEl.textContent = 'No active tab detected.';
    return;
  }

  chrome.tabs.sendMessage(tab.id, { type: 'VOXFORMLY_SCAN_FIELDS', profile: profileData }, (resp) => {
    if (chrome.runtime.lastError || !resp) {
      statusEl.textContent = 'Open a supported .gov.in / .nic.in / .ac.in form tab and refresh once.';
      return;
    }
    lastMatched = resp.matches || [];
    if (lastMatched.length === 0) {
      statusEl.textContent = 'No matching form inputs found on this page yet.';
      return;
    }
    statusEl.textContent = 'Found ' + lastMatched.length + ' matching fields. Verify before filling:';
    lastMatched.forEach((m) => {
      const div = document.createElement('div');
      div.className = 'row';
      div.innerHTML = '<strong>' + m.label + '</strong><br/><code>' + m.value + '</code>';
      previewEl.appendChild(div);
    });
    fillBtn.style.display = 'block';
  });
});

fillBtn.addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  chrome.tabs.sendMessage(tab.id, { type: 'VOXFORMLY_FILL_FIELDS', matches: lastMatched }, (resp) => {
    if (resp && resp.ok) {
      statusEl.textContent = 'Filled ' + resp.filledCount + ' fields! Review & complete CAPTCHA/OTP manually.';
    }
  });
});`;

const CONTENT_JS = `// VoxFormly Manifest V3 Content Script
// Scans live portal inputs by label/name/id heuristics. Never touches password/OTP fields and never auto-submits.
const FIELD_MATCHERS = [
  { key: 'fullName', terms: ['full name', 'fullname', 'candidate name', 'applicant name', 'student name', 'name'] },
  { key: 'fatherOrGuardianName', terms: ['father', 'guardian', 'mother', 'parent'] },
  { key: 'dateOfBirth', terms: ['dob', 'birth', 'date of birth'] },
  { key: 'gender', terms: ['gender', 'sex'] },
  { key: 'email', terms: ['email', 'e-mail'] },
  { key: 'phone', terms: ['mobile', 'phone', 'contact'] },
  { key: 'annualFamilyIncome', terms: ['income', 'annual income'] },
  { key: 'communityCategory', terms: ['community', 'caste', 'category'] },
  { key: 'institutionName', terms: ['college', 'institution', 'school', 'university'] },
  { key: 'highestQualification', terms: ['qualification', 'degree', 'education'] },
  { key: 'bankIfsc', terms: ['ifsc'] },
  { key: 'bankName', terms: ['bank name'] },
  { key: 'address', terms: ['address', 'correspondence', 'street'] },
  { key: 'district', terms: ['district'] },
  { key: 'state', terms: ['state', 'domicile'] },
  { key: 'pincode', terms: ['pincode', 'pin code', 'postal', 'zip'] },
  { key: 'aadhaarMasked', terms: ['aadhaar', 'aadhar'] }
];

function describeElement(el) {
  let labelText = '';
  if (el.id) {
    const lbl = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
    if (lbl) labelText = lbl.innerText || '';
  }
  if (!labelText && el.closest('label')) {
    labelText = el.closest('label').innerText || '';
  }
  return [
    labelText,
    el.getAttribute('aria-label') || '',
    el.getAttribute('placeholder') || '',
    el.name || '',
    el.id || ''
  ].join(' ').toLowerCase();
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === 'VOXFORMLY_SCAN_FIELDS') {
    const profile = msg.profile || {};
    const inputs = Array.from(document.querySelectorAll('input, textarea, select'));
    const matches = [];
    inputs.forEach((el, index) => {
      const type = (el.type || '').toLowerCase();
      if (['hidden', 'password', 'submit', 'button', 'file', 'checkbox', 'radio'].includes(type)) return;
      if (el.disabled || el.readOnly) return;
      const hint = describeElement(el);
      if (hint.includes('otp') || hint.includes('captcha') || hint.includes('password')) return;
      for (const rule of FIELD_MATCHERS) {
        const val = profile[rule.key];
        if (!val) continue;
        if (rule.terms.some((t) => hint.includes(t))) {
          el.setAttribute('data-vx-idx', String(index));
          matches.push({ vxIdx: String(index), key: rule.key, label: hint.slice(0, 48).trim(), value: String(val) });
          break;
        }
      }
    });
    sendResponse({ ok: true, matches });
    return true;
  }

  if (msg.type === 'VOXFORMLY_FILL_FIELDS') {
    let filledCount = 0;
    for (const m of msg.matches || []) {
      const el = document.querySelector('[data-vx-idx="' + m.vxIdx + '"]');
      if (el && !el.disabled && !el.readOnly) {
        el.value = m.value;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        el.style.outline = '2px solid #7c3aed';
        filledCount++;
      }
    }
    sendResponse({ ok: true, filledCount });
    return true;
  }
});`;

const README_TXT = `VoxFormly Chrome Extension (Manifest V3) — Setup Instructions

1. Extract this ZIP file into a folder on your computer.
2. Open Chrome and visit chrome://extensions
3. Turn ON "Developer mode" (top right).
4. Click "Load unpacked" and select the extracted folder.
5. In VoxFormly Web App -> Fill a Form -> Chrome Extension & Autofill, click "Copy Profile Sync JSON".
6. Open any supported government form (.gov.in / .nic.in / .ac.in), click the VoxFormly extension icon, paste your Profile JSON, click Scan, review matched fields, and click Fill.

Security Note: Passwords, Aadhaar OTPs, and CAPTCHAs are never stored or bypassed.`;

export const PortalAutofillModule: React.FC<PortalAutofillModuleProps> = ({
  profile,
  onCreateTrackedRecord,
}) => {
  const t = getUiStrings(profile.preferredLanguage);
  const [selectedPortalId, setSelectedPortalId] = useState(SUPPORTED_PORTALS[0].id);
  const [portalValues, setPortalValues] = useState<Record<string, string>>({});
  const [autofillApplied, setAutofillApplied] = useState(false);
  const [manualReviewChecked, setManualReviewChecked] = useState(false);
  const [submittedReceiptId, setSubmittedReceiptId] = useState<string | null>(null);
  const [copiedSyncJson, setCopiedSyncJson] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [speakingGuide, setSpeakingGuide] = useState(false);

  const handleToggleSpeakGuide = async () => {
    unlockVoicePlayback();
    if (speakingGuide) {
      stopActiveVoicePlayback();
      setSpeakingGuide(false);
      return;
    }
    const text =
      'Step 1: Download the Chrome Extension zip and load unpacked in Chrome Extensions. Step 2: Copy your Profile Sync JSON and paste it in the extension popup. Step 3: Open any government website, click Scan, review matched fields, and click Fill.';
    setSpeakingGuide(true);
    try {
      await playVoiceReply(text, profile.preferredLanguage, {
        onEnded: () => setSpeakingGuide(false),
      });
    } catch {
      setSpeakingGuide(false);
    }
  };

  const activePortal =
    SUPPORTED_PORTALS.find((p) => p.id === selectedPortalId) ?? SUPPORTED_PORTALS[0];

  useEffect(() => {
    setPortalValues({});
    setAutofillApplied(false);
    setManualReviewChecked(false);
    setSubmittedReceiptId(null);
  }, [selectedPortalId]);

  const handleDownloadExtensionZip = () => {
    downloadZipBundle('voxformly-chrome-extension.zip', [
      { name: 'manifest.json', content: MANIFEST_JSON },
      { name: 'popup.html', content: POPUP_HTML },
      { name: 'popup.js', content: POPUP_JS },
      { name: 'content.js', content: CONTENT_JS },
      { name: 'README.txt', content: README_TXT },
    ]);
  };

  const handleCopyProfileJson = async () => {
    const syncPayload = {
      fullName: profile.fullName,
      fatherOrGuardianName: profile.fatherOrGuardianName,
      dateOfBirth: profile.dateOfBirth,
      gender: profile.gender,
      email: profile.email,
      phone: profile.phone,
      state: profile.state,
      district: profile.district,
      address: profile.address,
      pincode: profile.pincode,
      aadhaarMasked: profile.aadhaarMasked,
      annualFamilyIncome: profile.annualFamilyIncome,
      communityCategory: profile.communityCategory,
      highestQualification: profile.highestQualification,
      institutionName: profile.institutionName,
      bankName: profile.bankName,
      bankIfsc: profile.bankIfsc,
    };
    await navigator.clipboard.writeText(JSON.stringify(syncPayload, null, 2));
    setCopiedSyncJson(true);
    setTimeout(() => setCopiedSyncJson(false), 2500);
  };

  const handleRunDemoAutofill = () => {
    if (!profile.consentToAutofill) return;
    const mapped: Record<string, string> = {};
    activePortal.fields.forEach((f) => {
      mapped[f.portalFieldId] = String(profile[f.profileKey] ?? '');
    });
    setPortalValues(mapped);
    setAutofillApplied(true);
    setSubmittedReceiptId(null);
  };

  const handleResetSimulator = () => {
    setPortalValues({});
    setAutofillApplied(false);
    setManualReviewChecked(false);
    setSubmittedReceiptId(null);
  };

  const handleLogDemoPractice = async () => {
    if (!manualReviewChecked) return;
    setSubmitting(true);
    try {
      const appNo = `DEMO-${activePortal.id.replace('portal-', '').toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const today = new Date().toISOString().slice(0, 10);
      await onCreateTrackedRecord({
        applicationNumber: appNo,
        title: `[Demo Practice] ${activePortal.name}`,
        portalName: activePortal.name,
        officialStatusUrl: `https://${activePortal.domain.split(' ')[0]}`,
        category: activePortal.category,
        submissionDate: today,
        deadlineOrAdmitDate: 'Demo practice only',
        status: 'Drafting',
        sourceType: 'Demo example',
        stages: [
          { label: 'Practice preview completed', status: 'Completed', date: today },
          { label: 'Official portal filing', status: 'Awaiting official update', date: 'Not yet filed' },
          { label: 'Final approval', status: 'Awaiting official update', date: 'Awaiting portal' },
        ],
        notes: 'Logged from the VoxFormly interactive practice demo (not an official portal submission).',
        isDemo: true,
      });
      setSubmittedReceiptId(appNo);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Real Chrome Extension Card (Primary Action) */}
      <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-white via-[#F5F3FF]/60 to-sky-50/60 p-4 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-2 text-xs font-bold text-violet-700">
              <Chrome className="h-4 w-4 shrink-0" />
              <span>{t.tabAutofillPortal} · {t.defaultLanguageBadge}: {profile.preferredLanguage}</span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-bold text-indigo-950">
              Autofill Real `.gov.in` Portals in Chrome
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 max-w-2xl">
              Download the complete Chrome extension bundle (`manifest.json`, `popup.html`,
              `popup.js`, `content.js`), copy your cloud profile JSON, and fill live
              fields on official government sites with preview &amp; manual confirmation.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleSpeakGuide}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 whitespace-nowrap cursor-pointer"
            >
              {speakingGuide ? (
                <Square className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Volume2 className="h-4 w-4" />
              )}
              <span>{speakingGuide ? t.stopVoiceBtn : 'Voice Instructions'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyProfileJson}
              disabled={!profile.consentToAutofill}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-violet-200 bg-white px-4 py-2 text-xs font-semibold text-violet-800 hover:bg-violet-50 disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {copiedSyncJson ? (
                <>
                  <Check className="h-4 w-4 text-emerald-600" />
                  <span>Profile JSON Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>Copy Profile Sync JSON</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadExtensionZip}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700 shadow-sm whitespace-nowrap cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>Download Extension (.zip)</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-violet-100 pt-4 text-xs text-slate-700 sm:grid-cols-3">
          <div className="rounded-xl bg-white/90 border border-violet-100 p-3">
            <span className="font-bold text-violet-700">Step 1 · Load Unpacked</span>
            <p className="mt-1">
              Unzip `voxformly-chrome-extension.zip`, open `chrome://extensions`, enable
              Developer Mode, and click Load Unpacked.
            </p>
          </div>
          <div className="rounded-xl bg-white/90 border border-violet-100 p-3">
            <span className="font-bold text-violet-700">Step 2 · Sync Profile</span>
            <p className="mt-1">
              Click &ldquo;Copy Profile Sync JSON&rdquo; above and paste it once inside
              the extension popup.
            </p>
          </div>
          <div className="rounded-xl bg-white/90 border border-violet-100 p-3">
            <span className="font-bold text-violet-700">Step 3 · Scan &amp; Fill</span>
            <p className="mt-1">
              Visit any `.gov.in` / `.nic.in` portal, click Scan in the popup, review
              matched inputs, and confirm Autofill.
            </p>
          </div>
        </div>
      </div>

      {/* Security Guardrail Notice */}
      <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <Lock className="mt-0.5 h-5 w-5 shrink-0 text-violet-600" />
        <div className="text-xs leading-relaxed text-slate-600">
          <span className="font-semibold text-indigo-950">
            Strict Security Boundary:{' '}
          </span>
          Both the Chrome Extension and VoxFormly never store portal passwords or Aadhaar
          OTPs, never bypass CAPTCHA, and never auto-submit forms without your explicit
          review.
        </div>
      </div>

      {/* Clearly-Labeled Practice Demo Simulator */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="inline-block rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
              DEMO PRACTICE PREVIEW
            </span>
            <h3 className="mt-1 font-display text-base font-bold text-indigo-950">
              Interactive Practice Simulator (Test Field Mapping Safely)
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {SUPPORTED_PORTALS.map((portal) => (
            <button
              key={portal.id}
              type="button"
              onClick={() => setSelectedPortalId(portal.id)}
              className={`min-h-[38px] rounded-xl border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedPortalId === portal.id
                  ? 'border-violet-600 bg-violet-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-violet-300'
              }`}
            >
              {portal.name}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Saved Profile Field Mapping Table */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="font-display text-base font-bold text-indigo-950">
                Your Cloud Profile Values
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {activePortal.domain} · {activePortal.purpose}
              </p>
            </div>
            <div className="divide-y divide-slate-200">
              {activePortal.fields.map((field) => (
                <div key={field.portalFieldId} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-600">
                      {field.portalLabel}
                    </span>
                    <span className="font-mono text-[11px] text-violet-700">
                      {field.profileKey}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-xs font-semibold text-indigo-950 tabular-nums break-words">
                    {String(profile[field.profileKey] || '— Not set yet —')}
                  </p>
                </div>
              ))}
            </div>
            <div className="border-t border-slate-200 bg-slate-50 px-5 py-3 text-xs text-slate-600">
              {activePortal.portalNote}
            </div>
          </div>

          {/* Right: Practice Preview Form */}
          <div className="lg:col-span-7 rounded-2xl border border-violet-200 bg-white overflow-hidden shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-violet-100 bg-gradient-to-r from-violet-50 to-sky-50 px-4 sm:px-5 py-4 text-indigo-950">
              <div>
                <p className="font-mono text-[11px] text-amber-800 font-semibold">
                  [DEMO PRACTICE FORM] · Target: https://{activePortal.domain.split(' ')[0]}
                </p>
                <h2 className="font-display text-base font-bold">{activePortal.name}</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetSimulator}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset
                </button>
                <button
                  type="button"
                  disabled={!profile.consentToAutofill}
                  onClick={handleRunDemoAutofill}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Preview Autofill
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              {!profile.consentToAutofill && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    Autofill reuse consent is disabled in My Profile. Enable consent to
                    populate portal fields or copy Sync JSON.
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {activePortal.fields.map((field) => {
                  const value = portalValues[field.portalFieldId] ?? '';
                  const isPopulated = autofillApplied && value.length > 0;
                  return (
                    <div key={field.portalFieldId}>
                      <label
                        htmlFor={`sim-${field.portalFieldId}`}
                        className="block text-xs font-semibold text-slate-700"
                      >
                        {field.portalLabel}{' '}
                        {field.required && <span className="text-red-600">*</span>}
                      </label>
                      <input
                        id={`sim-${field.portalFieldId}`}
                        type={field.inputType}
                        value={value}
                        onChange={(e) =>
                          setPortalValues((prev) => ({
                            ...prev,
                            [field.portalFieldId]: e.target.value,
                          }))
                        }
                        placeholder="Empty practice field..."
                        className={`mt-1 min-h-[40px] w-full rounded-xl border px-3 py-2 text-sm transition-colors focus:outline-none ${
                          isPopulated
                            ? 'border-emerald-300 bg-emerald-50/50 text-indigo-950 font-medium'
                            : 'border-slate-200 bg-slate-50 text-indigo-950 focus:border-violet-500 focus:bg-white'
                        }`}
                      />
                    </div>
                  );
                })}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={manualReviewChecked}
                    onChange={(e) => setManualReviewChecked(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-violet-600"
                  />
                  <span>
                    I reviewed these practice fields (for real submission, use the
                    official portal + Chrome Extension).
                  </span>
                </label>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  {submittedReceiptId ? (
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        Saved demo practice note ({submittedReceiptId}) to Tracker.
                      </span>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500">
                      {autofillApplied
                        ? 'Preview populated from your real cloud profile.'
                        : 'Tap "Preview Autofill" to test field mapping.'}
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={!manualReviewChecked || !autofillApplied || submitting}
                    onClick={handleLogDemoPractice}
                    className="min-h-[40px] rounded-xl bg-indigo-950 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-900 disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {submitting ? 'Saving...' : 'Save Demo Practice Note'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
