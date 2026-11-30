import { jsPDF } from 'jspdf';
import type {
  AnalyzedForm,
  OfflineChecklist,
  OfflineChecklistItem,
} from '../types/voxformly';
import type { ApplicationDocPreset } from './portalGuidesAndFees';

const STORAGE_KEY = 'voxformly_offline_checklists_v1';

export function loadOfflineChecklists(): OfflineChecklist[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineChecklist[]) : [];
  } catch {
    return [];
  }
}

function writeOfflineChecklists(list: OfflineChecklist[]): OfflineChecklist[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Ignore storage quota errors
    }
  }
  return list;
}

export function upsertOfflineChecklist(entry: OfflineChecklist): OfflineChecklist[] {
  const existing = loadOfflineChecklists();
  const idx = existing.findIndex((item) => item.id === entry.id);
  const next =
    idx >= 0
      ? existing.map((item, i) => (i === idx ? entry : item))
      : [entry, ...existing];
  return writeOfflineChecklists(next);
}

export function syncAnalyzedFormToOffline(form: AnalyzedForm): OfflineChecklist[] {
  const existing = loadOfflineChecklists().find((c) => c.id === form.id);
  const existingCheckedByName = new Map<string, boolean>();
  existing?.items.forEach((it) => {
    existingCheckedByName.set(it.docName.toLowerCase(), it.checked);
  });

  const checklist: OfflineChecklist = {
    id: form.id || `form_${form.title.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
    title: form.title,
    authority: form.issuingAuthority || form.category,
    updatedAt: new Date().toISOString(),
    source: 'Analyzed form',
    notes: form.plainSummary.slice(0, 220),
    items: (form.requiredDocuments || []).map((doc, idx) => ({
      id: `item_${idx}`,
      docName: doc.docName,
      purpose: doc.purpose,
      isMandatory: doc.isMandatory,
      acceptedFormat: doc.acceptedFormat,
      checked: existingCheckedByName.get(doc.docName.toLowerCase()) ?? false,
    })),
  };
  return upsertOfflineChecklist(checklist);
}

export function savePresetAsOfflineChecklist(
  preset: ApplicationDocPreset,
): OfflineChecklist[] {
  const checklist: OfflineChecklist = {
    id: preset.id,
    title: preset.title,
    authority: preset.authority,
    updatedAt: new Date().toISOString(),
    source: 'Preset guide',
    notes: `Saved for offline readiness (${preset.category}).`,
    items: preset.requiredDocuments.map((d, idx) => ({
      id: `${preset.id}_item_${idx}`,
      docName: d.docName,
      purpose: d.purpose,
      isMandatory: d.isMandatory,
      acceptedFormat: d.acceptedFormat,
      checked: false,
    })),
  };
  return upsertOfflineChecklist(checklist);
}

export function createCustomOfflineChecklist(
  title: string,
  authority: string,
  items: Array<Omit<OfflineChecklistItem, 'id' | 'checked'>>,
): OfflineChecklist[] {
  const id = `custom_${Date.now()}`;
  const checklist: OfflineChecklist = {
    id,
    title: title.trim(),
    authority: authority.trim() || 'Personal Checklist',
    updatedAt: new Date().toISOString(),
    source: 'Custom',
    notes: 'Stored locally on your device for offline use without internet.',
    items: items.map((it, idx) => ({
      ...it,
      id: `${id}_${idx}`,
      checked: false,
    })),
  };
  return upsertOfflineChecklist(checklist);
}

export function toggleOfflineChecklistItem(
  checklistId: string,
  itemId: string,
): OfflineChecklist[] {
  const list = loadOfflineChecklists().map((c) => {
    if (c.id !== checklistId) return c;
    return {
      ...c,
      updatedAt: new Date().toISOString(),
      items: c.items.map((it) =>
        it.id === itemId ? { ...it, checked: !it.checked } : it,
      ),
    };
  });
  return writeOfflineChecklists(list);
}

export function deleteOfflineChecklist(checklistId: string): OfflineChecklist[] {
  const list = loadOfflineChecklists().filter((c) => c.id !== checklistId);
  return writeOfflineChecklists(list);
}

export function downloadOfflineChecklistPdf(checklist: OfflineChecklist) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 48;
  const pageWidth = doc.internal.pageSize.getWidth();
  const maxWidth = pageWidth - margin * 2;
  let y = 56;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`Offline Checklist: ${checklist.title}`, margin, y);
  y += 18;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`${checklist.authority}  |  Saved locally for offline access`, margin, y);
  y += 22;

  doc.setTextColor(15, 23, 42);
  checklist.items.forEach((item, idx) => {
    if (y > 750) {
      doc.addPage();
      y = 56;
    }
    const box = item.checked ? '[x]' : '[ ]';
    const line = `${box} ${idx + 1}. ${item.docName} (${item.isMandatory ? 'Mandatory' : 'Optional'} · ${item.acceptedFormat})`;
    const wrapped = doc.splitTextToSize(line, maxWidth);
    for (const w of wrapped) {
      doc.text(w, margin, y);
      y += 14;
    }
    if (item.purpose) {
      doc.setTextColor(71, 85, 105);
      const sub = doc.splitTextToSize(`    ${item.purpose}`, maxWidth);
      for (const s of sub) {
        doc.text(s, margin, y);
        y += 13;
      }
      doc.setTextColor(15, 23, 42);
    }
    y += 4;
  });

  doc.save(
    `VoxFormly_Offline_${checklist.title.replace(/[^a-z0-9]/gi, '_')}.pdf`,
  );
}
