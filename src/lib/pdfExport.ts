import { jsPDF } from 'jspdf';
import { PDFCheckBox, PDFDocument, PDFDropdown, PDFTextField } from 'pdf-lib';
import type { AnalyzedForm, GrievanceDraft } from '../types/voxformly';

export function downloadGrievancePdf(draft: GrievanceDraft) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 48;
  const pageWidth = doc.internal.pageSize.getWidth();
  const maxLineWidth = pageWidth - margin * 2;
  let y = 56;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('VoxFormly — Formal Citizen Grievance / RTI Draft', margin, y);
  y += 20;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Application ID: ${draft.applicationNumber}  |  Scheme: ${draft.schemeName}  |  Issue: ${draft.issueType}`,
    margin,
    y,
  );
  y += 16;
  doc.text(
    `Recommended Portal: ${draft.officialPortalName} (${draft.officialPortalUrl})`,
    margin,
    y,
  );
  y += 20;

  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, pageWidth - margin, y);
  y += 22;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Official English Draft', margin, y);
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  const englishLines = doc.splitTextToSize(draft.englishLetter, maxLineWidth);
  for (const line of englishLines) {
    if (y > 760) {
      doc.addPage();
      y = 56;
    }
    doc.text(line, margin, y);
    y += 15;
  }

  if (draft.regionalLanguage !== 'English' && draft.regionalLetter.trim()) {
    y += 18;
    if (y > 720) {
      doc.addPage();
      y = 56;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(`Reference Summary (${draft.regionalLanguage})`, margin, y);
    y += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const regionalLines = doc.splitTextToSize(
      'Note: Unicode regional script preview is preserved inside VoxFormly for copy-paste; official portal submission uses the English draft above.',
      maxLineWidth,
    );
    for (const line of regionalLines) {
      doc.text(line, margin, y);
      y += 14;
    }
  }

  doc.save(`VoxFormly_${draft.applicationNumber}_Draft.pdf`);
}

export function downloadChecklistPdf(form: AnalyzedForm) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 48;
  const pageWidth = doc.internal.pageSize.getWidth();
  const maxLineWidth = pageWidth - margin * 2;
  let y = 56;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(form.title, margin, y);
  y += 18;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`${form.issuingAuthority}  |  Category: ${form.category}`, margin, y);
  y += 22;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Required Document Checklist', margin, y);
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  form.requiredDocuments.forEach((item, index) => {
    if (y > 750) {
      doc.addPage();
      y = 56;
    }
    const line = `${index + 1}. [${item.isMandatory ? 'Mandatory' : 'Optional'}] ${item.docName} — ${item.purpose} (${item.acceptedFormat})`;
    const wrapped = doc.splitTextToSize(line, maxLineWidth);
    for (const w of wrapped) {
      doc.text(w, margin, y);
      y += 14;
    }
    y += 4;
  });

  y += 14;
  if (y > 720) {
    doc.addPage();
    y = 56;
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Field Preparation Summary', margin, y);
  y += 16;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  form.fields.forEach((f, idx) => {
    if (y > 740) {
      doc.addPage();
      y = 56;
    }
    const text = `${idx + 1}. ${f.fieldName} (${f.isMandatory ? 'Required' : 'Optional'}): ${f.currentValue || `Example: ${f.exampleAnswer}`}`;
    const wrapped = doc.splitTextToSize(text, maxLineWidth);
    for (const w of wrapped) {
      doc.text(w, margin, y);
      y += 14;
    }
    y += 3;
  });

  doc.save(`VoxFormly_${form.title.replace(/[^a-z0-9]/gi, '_')}_Checklist.pdf`);
}

function toPdfSafeText(input: string): string {
  return String(input || '')
    .replace(/₹/g, 'Rs. ')
    .replace(/[^\x20-\x7E\n\r\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildStructuredSummaryDoc(form: AnalyzedForm): jsPDF {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 44;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const maxWidth = pageWidth - margin * 2;
  let y = 52;

  const ensureSpace = (needed = 40) => {
    if (y + needed > pageHeight - 54) {
      doc.addPage();
      y = 52;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(30, 27, 75);
  const titleLines = doc.splitTextToSize(
    toPdfSafeText(form.title) || 'Completed Application Form',
    maxWidth,
  );
  for (const line of titleLines) {
    doc.text(line, margin, y);
    y += 18;
  }

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    toPdfSafeText(
      `${form.issuingAuthority || 'Official Authority'}  |  Category: ${form.category || 'Application'}`,
    ),
    margin,
    y,
  );
  y += 14;
  doc.text(
    `Prepared with VoxFormly on ${new Date().toLocaleDateString('en-IN')} — Citizen Review Draft (Not Officially Approved)`,
    margin,
    y,
  );
  y += 14;

  doc.setDrawColor(196, 181, 253);
  doc.setLineWidth(1);
  doc.line(margin, y, pageWidth - margin, y);
  y += 20;

  const sectionOrder: string[] = [];
  const sectionMap = new Map<string, typeof form.fields>();
  for (const field of form.fields) {
    const sec = field.sectionName || 'General Details';
    if (!sectionMap.has(sec)) {
      sectionOrder.push(sec);
      sectionMap.set(sec, []);
    }
    sectionMap.get(sec)!.push(field);
  }

  for (const secName of sectionOrder) {
    ensureSpace(55);
    doc.setFillColor(245, 243, 255);
    doc.rect(margin, y - 12, maxWidth, 22, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(76, 29, 149);
    doc.text(toPdfSafeText(secName).toUpperCase(), margin + 8, y + 3);
    y += 24;

    const secFields = sectionMap.get(secName) || [];
    for (const field of secFields) {
      const isOfficial =
        Boolean(field.isOfficialUseOnly) || field.fieldType === 'official_only';
      const rawAnswer = (field.currentValue || '').trim();
      const displayAnswer = isOfficial
        ? '[Left Blank - Official Use / Signature Only]'
        : rawAnswer
          ? toPdfSafeText(rawAnswer)
          : field.isMandatory
            ? '[Not Filled - Required]'
            : '[Left Blank]';

      const labelText = `${toPdfSafeText(field.fieldName)}${field.isMandatory && !isOfficial ? ' *' : ''}`;
      const labelLines = doc.splitTextToSize(labelText, maxWidth - 16);
      const ansLines = doc.splitTextToSize(displayAnswer, maxWidth - 16);

      ensureSpace(labelLines.length * 13 + ansLines.length * 14 + 18);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(51, 65, 85);
      for (const l of labelLines) {
        doc.text(l, margin + 6, y);
        y += 13;
      }

      doc.setFont('helvetica', rawAnswer && !isOfficial ? 'normal' : 'italic');
      doc.setFontSize(10.5);
      doc.setTextColor(
        rawAnswer && !isOfficial ? 15 : 100,
        rawAnswer && !isOfficial ? 23 : 116,
        rawAnswer && !isOfficial ? 42 : 139,
      );
      for (const a of ansLines) {
        doc.text(a, margin + 6, y);
        y += 14;
      }

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(margin, y + 2, pageWidth - margin, y + 2);
      y += 14;
    }

    y += 8;
  }

  if (form.requiredDocuments.length > 0) {
    ensureSpace(60);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(30, 27, 75);
    doc.text('Required Supporting Enclosures to Attach:', margin, y);
    y += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    form.requiredDocuments.forEach((d, idx) => {
      ensureSpace(20);
      const line = `${idx + 1}. ${toPdfSafeText(d.docName)} (${d.isMandatory ? 'Mandatory' : 'Optional'}) - ${toPdfSafeText(d.acceptedFormat)}`;
      const wrapped = doc.splitTextToSize(line, maxWidth);
      for (const w of wrapped) {
        doc.text(w, margin + 6, y);
        y += 13;
      }
    });
    y += 14;
  }

  ensureSpace(65);
  doc.setDrawColor(148, 163, 184);
  doc.rect(margin, y, maxWidth, 48);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Applicant Signature (Sign after printing if submitting offline): ___________________________   Date: ____________',
    margin + 10,
    y + 28,
  );

  return doc;
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function normalizeMatchKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export async function downloadCompletedFormPdf(
  form: AnalyzedForm,
  originalFile?: { base64: string; mimeType: string; name?: string } | null,
) {
  const safeFileName = (toPdfSafeText(form.title) || 'Completed_Form')
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_|_$/g, '');
  const filename = `VoxFormly_${safeFileName}_Completed.pdf`;

  const summaryDoc = buildStructuredSummaryDoc(form);

  if (originalFile?.base64 && originalFile.mimeType) {
    try {
      const origBytes = base64ToUint8(originalFile.base64);
      const summaryBytes = summaryDoc.output('arraybuffer');

      if (originalFile.mimeType === 'application/pdf') {
        const origPdf = await PDFDocument.load(origBytes, {
          ignoreEncryption: true,
        });

        // Fill matching AcroForm fields directly inside original PDF if present
        try {
          const pdfForm = origPdf.getForm();
          const acroFields = pdfForm.getFields();
          for (const af of acroFields) {
            const acroKey = normalizeMatchKey(af.getName());
            const matched = form.fields.find((f) => {
              if (f.isOfficialUseOnly || f.fieldType === 'official_only') return false;
              if (!f.currentValue.trim()) return false;
              const fKey = normalizeMatchKey(f.fieldName);
              const pKey = normalizeMatchKey(f.mappedProfileKey || '');
              return (
                acroKey === fKey ||
                (pKey && acroKey.includes(pKey)) ||
                acroKey.includes(fKey) ||
                fKey.includes(acroKey)
              );
            });
            if (!matched) continue;
            if (af instanceof PDFTextField) {
              af.setText(toPdfSafeText(matched.currentValue));
            } else if (af instanceof PDFCheckBox) {
              const v = matched.currentValue.toLowerCase();
              if (v === 'yes' || v === 'true' || v === 'checked') {
                af.check();
              } else {
                af.uncheck();
              }
            } else if (af instanceof PDFDropdown) {
              try {
                af.select(toPdfSafeText(matched.currentValue));
              } catch {
                // Ignore mismatch
              }
            }
          }
        } catch {
          // Flat / non-AcroForm PDF — continue and append structured filled summary pages
        }

        const summaryPdf = await PDFDocument.load(summaryBytes);
        const copiedPages = await origPdf.copyPages(
          summaryPdf,
          summaryPdf.getPageIndices(),
        );
        for (const p of copiedPages) {
          origPdf.addPage(p);
        }

        const mergedBytes = await origPdf.save();
        const blob = new Blob([mergedBytes.buffer as ArrayBuffer], {
          type: 'application/pdf',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        return;
      }

      if (originalFile.mimeType.startsWith('image/')) {
        const outPdf = await PDFDocument.create();
        const embeddedImg = originalFile.mimeType.includes('png')
          ? await outPdf.embedPng(origBytes)
          : await outPdf.embedJpg(origBytes);
        const page = outPdf.addPage([595.28, 841.89]); // A4
        const maxW = 515;
        const maxH = 760;
        const scale = Math.min(maxW / embeddedImg.width, maxH / embeddedImg.height);
        const drawW = embeddedImg.width * scale;
        const drawH = embeddedImg.height * scale;
        page.drawImage(embeddedImg, {
          x: (595.28 - drawW) / 2,
          y: 841.89 - 40 - drawH,
          width: drawW,
          height: drawH,
        });

        const summaryPdf = await PDFDocument.load(summaryBytes);
        const copiedPages = await outPdf.copyPages(
          summaryPdf,
          summaryPdf.getPageIndices(),
        );
        for (const p of copiedPages) {
          outPdf.addPage(p);
        }

        const mergedBytes = await outPdf.save();
        const blob = new Blob([mergedBytes.buffer as ArrayBuffer], {
          type: 'application/pdf',
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        return;
      }
    } catch {
      // Fallback cleanly to jsPDF structured export below
    }
  }

  summaryDoc.save(filename);
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
