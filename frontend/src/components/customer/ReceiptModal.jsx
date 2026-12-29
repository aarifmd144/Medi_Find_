import { CheckCircle2, Download, Printer } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { Badge, Button, Modal } from '../ui';

const PAYMENT_METHOD_LABELS = {
  upi: 'Razorpay UPI',
  card: 'Credit / Debit Card',
  net_banking: 'Net Banking',
};

function formatDateTime(value) {
  if (!value) return '-';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatExpiry(value) {
  if (!value) return '-';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

function formatMethod(method) {
  const key = String(method || '').toLowerCase();
  return PAYMENT_METHOD_LABELS[key] || String(method || 'Online').toUpperCase();
}

function getInvoiceItems(invoice) {
  if (Array.isArray(invoice?.items) && invoice.items.length > 0) {
    return invoice.items;
  }
  return invoice?.item ? [invoice.item] : [];
}

function getGrandTotal(invoice, items) {
  if (invoice?.grandTotal !== undefined && invoice?.grandTotal !== null) {
    return Number(invoice.grandTotal);
  }
  return items.reduce((sum, it) => sum + Number(it?.totalAmount || 0), 0);
}

function downloadReceiptPdf(invoice) {
  const items = getInvoiceItems(invoice);
  const grandTotal = getGrandTotal(invoice, items);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const boxWidth = 92;
  const left = (pageWidth - boxWidth) / 2;
  const right = left + boxWidth;
  const pad = 6;
  const innerLeft = left + pad;
  const innerRight = right - pad;
  let y = 18;

  const drawDashedLine = (yPos) => {
    doc.setDrawColor(160, 160, 160);
    doc.setLineDashPattern([1.5, 1.5], 0);
    doc.line(innerLeft, yPos, innerRight, yPos);
    doc.setLineDashPattern([], 0);
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(invoice.pharmacy?.name || 'MediFind Pharmacy', pageWidth / 2, y, { align: 'center' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const addr = [invoice.pharmacy?.address, invoice.pharmacy?.city].filter(Boolean).join(', ');
  if (addr) {
    const addrLines = doc.splitTextToSize(addr, boxWidth - pad * 2);
    doc.text(addrLines, pageWidth / 2, y, { align: 'center' });
    y += addrLines.length * 3.8;
  }
  if (invoice.pharmacy?.phone) {
    doc.text(`Ph: ${invoice.pharmacy.phone}`, pageWidth / 2, y, { align: 'center' });
    y += 3.8;
  }
  if (invoice.pharmacy?.licenceNo) {
    doc.text(`DL No: ${invoice.pharmacy.licenceNo}`, pageWidth / 2, y, { align: 'center' });
    y += 3.8;
  }

  y += 2;
  drawDashedLine(y);
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('PHARMACY RECEIPT', pageWidth / 2, y, { align: 'center' });
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const metaRows = [
    ['Invoice No:', invoice.invoiceNumber],
    ['Order Code:', invoice.pickupCode],
    ['Date:', formatDateTime(invoice.issuedAt)],
    ['Customer:', invoice.customer?.name || '-'],
  ];
  if (invoice.customer?.uniqueId) {
    metaRows.push(['Customer ID:', invoice.customer.uniqueId]);
  }
  for (const [label, val] of metaRows) {
    doc.setFont('helvetica', 'bold');
    doc.text(label, innerLeft, y);
    doc.setFont('helvetica', 'normal');
    doc.text(String(val || '-'), innerRight, y, { align: 'right' });
    y += 4.2;
  }

  if (invoice.customer?.deliveryAddress) {
    doc.setFont('helvetica', 'bold');
    doc.text('Deliver To:', innerLeft, y);
    y += 3.8;
    doc.setFont('helvetica', 'normal');
    const delLines = doc.splitTextToSize(invoice.customer.deliveryAddress, boxWidth - pad * 2);
    doc.text(delLines, innerLeft, y);
    y += delLines.length * 3.8;
  }

  y += 1.5;
  drawDashedLine(y);
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('ITEM', innerLeft, y);
  doc.text('QTY', innerLeft + 46, y, { align: 'right' });
  doc.text('AMT', innerRight, y, { align: 'right' });
  y += 3;
  drawDashedLine(y);
  y += 4.5;

  for (const item of items) {
    const medTitle = [item?.medicineName, item?.strength].filter(Boolean).join(' ');
    const medLines = doc.splitTextToSize(medTitle || 'Medicine', 40);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(medLines, innerLeft, y);
    doc.setFont('helvetica', 'normal');
    doc.text(String(item?.quantity || 1), innerLeft + 46, y, { align: 'right' });
    doc.text(`Rs. ${Number(item?.totalAmount || 0).toFixed(2)}`, innerRight, y, { align: 'right' });
    y += medLines.length * 3.8 + 0.8;

    doc.setFontSize(7.5);
    doc.setTextColor(90, 95, 105);
    doc.text(`Unit: Rs. ${Number(item?.unitPrice || 0).toFixed(2)}`, innerLeft, y);
    y += 3.5;
    doc.text(
      `Batch: ${item?.batchNo || '-'}   Exp: ${formatExpiry(item?.expiryDate)}`,
      innerLeft,
      y
    );
    doc.setTextColor(0, 0, 0);
    y += 4.5;
  }

  drawDashedLine(y);
  y += 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('TOTAL PAID', innerLeft, y);
  doc.text(`Rs. ${grandTotal.toFixed(2)}`, innerRight, y, { align: 'right' });
  y += 5;

  drawDashedLine(y);
  y += 5;

  doc.setFontSize(8);
  doc.setFont('helvetica', 'bold');
  doc.text('PAYMENT DETAILS', innerLeft, y);
  y += 4.2;
  doc.setFont('helvetica', 'normal');
  doc.text('Status:', innerLeft, y);
  doc.setFont('helvetica', 'bold');
  doc.text('PAID (Online Payment)', innerRight, y, { align: 'right' });
  y += 4.2;

  doc.setFont('helvetica', 'normal');
  doc.text('Method:', innerLeft, y);
  doc.text(formatMethod(invoice.payment?.method), innerRight, y, { align: 'right' });
  y += 4.2;

  if (invoice.payment?.paymentId) {
    doc.text('Payment ID:', innerLeft, y);
    doc.text(String(invoice.payment.paymentId), innerRight, y, { align: 'right' });
    y += 4.5;
  }

  y += 3;
  doc.setFontSize(7.5);
  doc.setTextColor(100, 100, 100);
  doc.text('Thank you for ordering with MediFind', pageWidth / 2, y, { align: 'center' });

  doc.setDrawColor(210, 214, 220);
  doc.roundedRect(left, 12, boxWidth, y - 6, 2, 2);

  doc.save(`${invoice.invoiceNumber || 'medifind-receipt'}.pdf`);
}

function printReceipt(invoice) {
  const win = window.open('', '_blank', 'width=440,height=680');
  if (!win) return;
  const items = getInvoiceItems(invoice);
  const grandTotal = getGrandTotal(invoice, items);
  const addr = [invoice.pharmacy?.address, invoice.pharmacy?.city].filter(Boolean).join(', ');
  const itemsHtml = items
    .map((item) => {
      const medTitle = [item?.medicineName, item?.strength].filter(Boolean).join(' ');
      return `
        <div style="margin-bottom:6px;">
          <div class="row bold"><span>${medTitle}</span><span>Rs. ${Number(item?.totalAmount || 0).toFixed(2)}</span></div>
          <div class="muted">Qty: ${item?.quantity || 1} × Rs. ${Number(item?.unitPrice || 0).toFixed(2)}</div>
          <div class="muted">Batch: ${item?.batchNo || '-'} • Exp: ${formatExpiry(item?.expiryDate)}</div>
        </div>`;
    })
    .join('');

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${invoice.invoiceNumber}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    body { font-family: 'Courier New', monospace; background: #fff; color: #111; display: flex; justify-content: center; padding: 20px; }
    .receipt { width: 320px; border: 1px solid #d1d5db; padding: 16px; border-radius: 6px; }
    .center { text-align: center; }
    .hr { border-top: 1px dashed #9ca3af; margin: 10px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; margin: 4px 0; }
    .muted { color: #4b5563; font-size: 11px; }
    .bold { font-weight: 700; }
    .paid { display: inline-block; border: 1px solid #16a34a; color: #15803d; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 700; }
  </style>
</head>
<body>
  <div class="receipt">
    <div class="center bold" style="font-size:15px;">${invoice.pharmacy?.name || 'MediFind Pharmacy'}</div>
    <div class="center muted">${addr}</div>
    ${invoice.pharmacy?.phone ? `<div class="center muted">Ph: ${invoice.pharmacy.phone}</div>` : ''}
    ${invoice.pharmacy?.licenceNo ? `<div class="center muted">DL No: ${invoice.pharmacy.licenceNo}</div>` : ''}
    <div class="hr"></div>
    <div class="center bold" style="font-size:13px;">PHARMACY RECEIPT</div>
    <div class="row"><span>Invoice:</span><span class="bold">${invoice.invoiceNumber}</span></div>
    <div class="row"><span>Order Code:</span><span>${invoice.pickupCode}</span></div>
    <div class="row"><span>Date:</span><span>${formatDateTime(invoice.issuedAt)}</span></div>
    <div class="row"><span>Customer:</span><span>${invoice.customer?.name || '-'}</span></div>
    ${invoice.customer?.deliveryAddress ? `<div class="muted" style="margin-top:4px;">Deliver To: ${invoice.customer.deliveryAddress}</div>` : ''}
    <div class="hr"></div>
    ${itemsHtml}
    <div class="hr"></div>
    <div class="row bold" style="font-size:14px;"><span>TOTAL PAID</span><span>Rs. ${grandTotal.toFixed(2)}</span></div>
    <div class="hr"></div>
    <div class="row"><span>Status:</span><span class="paid">PAID • ONLINE</span></div>
    <div class="row"><span>Method:</span><span>${formatMethod(invoice.payment?.method)}</span></div>
    ${invoice.payment?.paymentId ? `<div class="row"><span>Payment ID:</span><span class="bold">${invoice.payment.paymentId}</span></div>` : ''}
    <div class="hr"></div>
    <div class="center muted">Thank you for ordering with MediFind</div>
  </div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
  win.document.close();
}

export function ReceiptModal({ open, onClose, invoice, loading }) {
  const items = getInvoiceItems(invoice);
  const grandTotal = getGrandTotal(invoice, items);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Digital Pharmacy Receipt"
      description={invoice ? `Invoice ${invoice.invoiceNumber}` : 'Loading receipt details...'}
    >
      {loading ? (
        <div style={{ padding: '24px', textAlign: 'center', color: 'var(--mf-text-muted)' }}>
          Loading receipt...
        </div>
      ) : !invoice ? (
        <div style={{ padding: '24px', textAlign: 'center', color: 'var(--mf-text-muted)' }}>
          Receipt unavailable.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', alignItems: 'center' }}>
          <div
            style={{
              width: '100%',
              maxWidth: '340px',
              padding: '16px',
              borderRadius: 'var(--mf-radius-md)',
              border: '1px solid var(--mf-border)',
              backgroundColor: 'var(--mf-surface)',
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
              fontSize: '12px',
              lineHeight: 1.5,
            }}
          >
            <div style={{ textAlign: 'center', marginBottom: '10px' }}>
              <div style={{ fontWeight: 700, fontSize: '14px' }}>{invoice.pharmacy?.name}</div>
              <div style={{ fontSize: '11px', color: 'var(--mf-text-muted)' }}>
                {[invoice.pharmacy?.address, invoice.pharmacy?.city].filter(Boolean).join(', ')}
              </div>
              {invoice.pharmacy?.phone && (
                <div style={{ fontSize: '11px', color: 'var(--mf-text-muted)' }}>
                  Ph: {invoice.pharmacy.phone}
                </div>
              )}
              {invoice.pharmacy?.licenceNo && (
                <div style={{ fontSize: '11px', color: 'var(--mf-text-muted)' }}>
                  DL No: {invoice.pharmacy.licenceNo}
                </div>
              )}
            </div>

            <div style={{ borderTop: '1px dashed var(--mf-border)', margin: '10px 0' }} />

            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
              <span style={{ color: 'var(--mf-text-muted)' }}>Invoice:</span>
              <strong>{invoice.invoiceNumber}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
              <span style={{ color: 'var(--mf-text-muted)' }}>Order Code:</span>
              <span>{invoice.pickupCode}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
              <span style={{ color: 'var(--mf-text-muted)' }}>Date:</span>
              <span>{formatDateTime(invoice.issuedAt)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: 'var(--mf-text-muted)' }}>Customer:</span>
              <span>{invoice.customer?.name}</span>
            </div>
            {invoice.customer?.deliveryAddress && (
              <div style={{ fontSize: '11px', color: 'var(--mf-text-muted)', marginTop: '4px' }}>
                Deliver To: {invoice.customer.deliveryAddress}
              </div>
            )}

            <div style={{ borderTop: '1px dashed var(--mf-border)', margin: '10px 0' }} />

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {items.map((item, idx) => (
                <div key={idx}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                    <span>
                      {item?.medicineName} {item?.strength}
                    </span>
                    <span>Rs. {Number(item?.totalAmount || 0).toFixed(2)}</span>
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--mf-text-muted)', marginTop: '2px' }}>
                    Qty: {item?.quantity || 1} × Rs. {Number(item?.unitPrice || 0).toFixed(2)}
                  </div>
                  <div style={{ fontSize: '11px', color: 'var(--mf-text-muted)', marginTop: '1px' }}>
                    Batch: {item?.batchNo || '-'} • Exp: {formatExpiry(item?.expiryDate)}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ borderTop: '1px dashed var(--mf-border)', margin: '10px 0' }} />

            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '13px' }}>
              <span>TOTAL PAID</span>
              <span>Rs. {grandTotal.toFixed(2)}</span>
            </div>

            <div style={{ borderTop: '1px dashed var(--mf-border)', margin: '10px 0' }} />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
              <span style={{ color: 'var(--mf-text-muted)' }}>Status:</span>
              <Badge variant="verified">
                <CheckCircle2 size={12} style={{ marginRight: '4px' }} />
                PAID • Online Payment
              </Badge>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
              <span style={{ color: 'var(--mf-text-muted)' }}>Method:</span>
              <span>{formatMethod(invoice.payment?.method)}</span>
            </div>
            {invoice.payment?.paymentId && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--mf-text-muted)' }}>Payment ID:</span>
                <strong>{invoice.payment.paymentId}</strong>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '8px', width: '100%', maxWidth: '340px' }}>
            <Button
              type="button"
              variant="outline"
              fullWidth
              leftIcon={<Printer size={15} />}
              onClick={() => printReceipt(invoice)}
            >
              Print
            </Button>
            <Button
              type="button"
              variant="primary"
              fullWidth
              leftIcon={<Download size={15} />}
              onClick={() => downloadReceiptPdf(invoice)}
            >
              Download PDF
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
