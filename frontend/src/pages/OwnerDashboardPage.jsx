import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { API_BASE_URL } from '../utils/api';
import { jsPDF } from 'jspdf';
import {
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  ClipboardList,
  Download,
  LayoutDashboard,
  MapPin,
  Plus,
  Printer,
  ShoppingCart,
  ShieldCheck,
  TrendingUp,
  Truck,
  User,
} from 'lucide-react';
import { CustomerProfileSection } from '../components/customer/CustomerProfileSection';
import { OrderTrackingBar } from '../components/ui/OrderTrackingBar';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import {
  Badge,
  Button,
  CameraCapture,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  FileUpload,
  Input,
  Modal,
  Select,
  Table,
  Tabs,
} from '../components/ui';
import { BarcodeScanner } from '../components/ui/BarcodeScanner';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiFetch as fetch } from '../utils/api';


function formatCustomerIdSearch(rawValue) {
  const str = String(rawValue || '').toUpperCase();
  const afterPrefix = str.startsWith('CUST-')
    ? str.slice(5)
    : str.startsWith('CUST')
      ? str.slice(4)
      : str.replace(/^C?U?S?T?-?/, '');
  const digits = afterPrefix.replace(/\D/g, '');
  if (digits.length <= 2) {
    return `CUST-${digits}`;
  }
  return `CUST-${digits.slice(0, 2)}-${digits.slice(2)}`;
}

const OWNER_NAV = [
  { label: 'Overview', to: '/owner', icon: LayoutDashboard },
  { label: 'Verification', to: '/owner#verification', icon: ShieldCheck },
  { label: 'Inventory & Batches', to: '/owner#stock', icon: Boxes },
  { label: 'Reservations', to: '/owner#reservations', icon: ClipboardList },
  { label: 'Delivery Orders', to: '/owner#delivery-orders', icon: ShoppingCart },
  { label: 'Supplier Orders', to: '/owner#purchase-orders', icon: Truck },
  { label: 'Owner Profile', to: '/owner#owner-profile', icon: User },
];

export function OwnerDashboardPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const activeSection = location.hash || '#overview';
  const isOverview = activeSection === '#overview';
  const isVerification = activeSection === '#verification';
  const isStock = activeSection === '#stock';
  const isReservations = activeSection === '#reservations';
  const isDeliveryOrders = activeSection === '#delivery-orders';
  const isSupplierOrders = activeSection === '#purchase-orders';
  const inspectedSupplierId = activeSection.startsWith('#supplier-')
    ? activeSection.replace('#supplier-', '')
    : null;
  const isSupplierInspect = Boolean(inspectedSupplierId);
  const isProfileView = activeSection === '#owner-profile';
  const { token, user } = useAuth();
  const { addToast } = useToast();
  const [search, setSearch] = useState('');
  const [reservationCustomerSearch, setReservationCustomerSearch] = useState('CUST-');
  const [deliveryOrderFilter, setDeliveryOrderFilter] = useState('to_deliver');
  const [restockOpen, setRestockOpen] = useState(false);

  const [pharmacy, setPharmacy] = useState(null);
  const [form, setForm] = useState({
    name: '',
    drugLicenceNo: '',
    gstin: '',
    phone: '+91 ',
    address: '',
    city: 'Chennai',
    latitude: '',
    longitude: '',
  });
  const [licenceDoc, setLicenceDoc] = useState(null);
  const [shopPhoto, setShopPhoto] = useState(null);
  const [photoSource, setPhotoSource] = useState('camera');
  const [locating, setLocating] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [lowStockItems, setLowStockItems] = useState([]);
  const [dashboardStats, setDashboardStats] = useState({
    stockCount: 0,
    lowStockCount: 0,
    activeHoldsCount: 0,
    forecastLabel: 'No data yet',
    stockRows: [],
  });
  const [nearExpiryDays, setNearExpiryDays] = useState('30');
  const [nearExpiryItems, setNearExpiryItems] = useState([]);
  const [alertExpiryDays, setAlertExpiryDays] = useState('30');
  const [alertLowStockThreshold, setAlertLowStockThreshold] = useState('10');
  const [emailAlertsEnabled, setEmailAlertsEnabled] = useState(true);
  const [alertSettingsLoaded, setAlertSettingsLoaded] = useState(false);
  const [savingAlertSettings, setSavingAlertSettings] = useState(false);
  const [ownerReservations, setOwnerReservations] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [reorderTarget, setReorderTarget] = useState(null);
  const [reorderQty, setReorderQty] = useState(20);
  const [confirmPo, setConfirmPo] = useState(null);
  const [confirmDeliveryCode, setConfirmDeliveryCode] = useState('DEL-');
  const [deliveryOtpTarget, setDeliveryOtpTarget] = useState(null);
  const [deliveryOtpInput, setDeliveryOtpInput] = useState('');
  const [inspectOrderTarget, setInspectOrderTarget] = useState(null);
  const [checkedMedIds, setCheckedMedIds] = useState({});
  const [batchInputs, setBatchInputs] = useState({});
  const [browseQtyMap, setBrowseQtyMap] = useState({});
  const [catalogueSearch, setCatalogueSearch] = useState('');
  const [linkedSuppliers, setLinkedSuppliers] = useState([]);
  const [allSuppliers, setAllSuppliers] = useState([]);
  const [availableSuppliers, setAvailableSuppliers] = useState([]);
  const [linkSupplierCode, setLinkSupplierCode] = useState('SUP-');
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [selectedMedicineId, setSelectedMedicineId] = useState('');
  const [orderQuantity, setOrderQuantity] = useState('50');
  const [aiOrderPrompt, setAiOrderPrompt] = useState('');
  const [aiRecommendation, setAiRecommendation] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [sendingOrder, setSendingOrder] = useState(false);

  // Fast stock entry (barcode)
  const [quickForm, setQuickForm] = useState({
    barcode: '',
    medicineId: '',
    name: '',
    strength: '500mg',
    batchNo: '',
    quantity: '20',
    unitPrice: '32',
    purchasePrice: '22',
    expiryDate: '2028-06-30',
  });

  // POS & Sales Report
  const [posSearch, setPosSearch] = useState('');
  const [posMatches, setPosMatches] = useState([]);
  const [posCart, setPosCart] = useState([]);
  const [posCustomer, setPosCustomer] = useState('Walk-in Customer');
  const [lastBill, setLastBill] = useState(null);
  const [reportPeriod, setReportPeriod] = useState('daily');
  const [salesReport, setSalesReport] = useState({
    summary: { totalRevenue: 0, totalUnits: 0, totalBills: 0 },
    series: [],
  });

  const loadReorderData = useCallback(async () => {
    if (!token) return;
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [dashRes, lowRes, nearRes, poRes, notifRes, reportRes, resvRes, linkedRes, alertRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/owner/dashboard`, { headers, credentials: 'include' }),
        fetch(`${API_BASE_URL}/api/owner/low-stock`, { headers, credentials: 'include' }),
        fetch(`${API_BASE_URL}/api/owner/near-expiry?days=${nearExpiryDays}`, { headers, credentials: 'include' }),
        fetch(`${API_BASE_URL}/api/owner/purchase-orders`, { headers, credentials: 'include' }),
        fetch(`${API_BASE_URL}/api/notifications`, { headers, credentials: 'include' }),
        fetch(`${API_BASE_URL}/api/owner/sales/report?period=${reportPeriod}`, { headers, credentials: 'include' }),
        fetch(`${API_BASE_URL}/api/owner/reservations`, { headers, credentials: 'include' }),
        fetch(`${API_BASE_URL}/api/owner/suppliers/linked`, { headers, credentials: 'include' }),
        fetch(`${API_BASE_URL}/api/owner/alert-settings`, { headers, credentials: 'include' }),
      ]);
      if (dashRes.ok) {
        const d = await dashRes.json();
        setDashboardStats({
          stockCount: d.stockCount || 0,
          lowStockCount: d.lowStockCount || 0,
          activeHoldsCount: d.activeHoldsCount || 0,
          forecastLabel: d.forecastLabel || 'No data yet',
          stockRows: d.stockRows || [],
        });
      }
      if (resvRes.ok) {
        const d = await resvRes.json();
        setOwnerReservations(d.reservations || []);
      }
      if (linkedRes.ok) {
        const ld = await linkedRes.json();
        const linked = ld.linkedSuppliers || [];
        const all = ld.allSuppliers || linked;
        setLinkedSuppliers(linked);
        setAllSuppliers(all);
        setAvailableSuppliers(ld.availableSuppliers || []);
        if (linked.length > 0 && !selectedSupplierId) {
          setSelectedSupplierId(String(linked[0].id));
          if (linked[0].catalogue?.length > 0) {
            setSelectedMedicineId(String(linked[0].catalogue[0].medicineId));
          }
        }
      }
      if (lowRes.ok) {
        const d = await lowRes.json();
        setLowStockItems(d.items || []);
      }
      if (nearRes.ok) {
        const d = await nearRes.json();
        setNearExpiryItems(d.items || []);
      }
      if (alertRes.ok && !alertSettingsLoaded) {
        const a = await alertRes.json();
        const daysStr = String(a.expiryAlertDays || 30);
        setAlertExpiryDays(daysStr);
        setAlertLowStockThreshold(String(a.lowStockAlertThreshold || 10));
        setEmailAlertsEnabled(Boolean(a.emailAlertsEnabled));
        setNearExpiryDays(daysStr);
        setAlertSettingsLoaded(true);
      }
      if (reportRes.ok) {
        const d = await reportRes.json();
        setSalesReport(d);
      }
      if (poRes.ok) {
        const d = await poRes.json();
        setPurchaseOrders(d.orders || []);
      }
      if (notifRes.ok) {
        const d = await notifRes.json();
        setNotifications(
          (d.notifications || []).map((n) => ({
            id: n.id,
            title: n.title,
            time: new Date(n.created_at).toLocaleTimeString(),
            read: n.is_read,
          }))
        );
      }
    } catch {
      // Ignore offline/test fetch errors
    }
  }, [token, nearExpiryDays, reportPeriod]);

  const lookupMedicine = async (params) => {
    if (!token) return [];
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`${API_BASE_URL}/api/owner/medicines/lookup?${qs}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.medicines || [];
  };

  const downloadBillPdf = (bill) => {
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text(bill.sale.pharmacyName || 'MediFind Pharmacy', 14, 18);
    doc.setFontSize(10);
    doc.text(`Bill No: ${bill.sale.bill_no}`, 14, 26);
    doc.text(`Customer: ${bill.sale.customer_name || 'Walk-in Customer'}`, 14, 32);
    doc.text(`Date: ${new Date(bill.sale.created_at).toLocaleString()}`, 14, 38);

    let y = 50;
    doc.text('Medicine', 14, y);
    doc.text('Qty', 110, y);
    doc.text('Price', 135, y);
    doc.text('Total', 165, y);
    y += 6;

    bill.items.forEach((it) => {
      doc.text(`${it.medicineName} (${it.strength || ''})`, 14, y);
      doc.text(String(it.quantity), 110, y);
      doc.text(`Rs.${Number(it.unitPrice).toFixed(2)}`, 135, y);
      doc.text(`Rs.${Number(it.lineTotal).toFixed(2)}`, 165, y);
      y += 7;
    });

    y += 4;
    doc.setFontSize(12);
    doc.text(`Grand Total: Rs. ${Number(bill.sale.total_amount).toFixed(2)}`, 14, y);
    doc.save(`${bill.sale.bill_no}.pdf`);
  };

  useEffect(() => {
    loadReorderData();
  }, [loadReorderData]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch(`${API_BASE_URL}/api/owner/pharmacy`, {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'include',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.pharmacy) return;
        const p = data.pharmacy;
        setPharmacy(p);
        setForm({
          name: p.name || '',
          drugLicenceNo: p.drug_licence_no || '',
          gstin: p.gstin || '',
          phone: p.phone || '+91 ',
          address: p.address || '',
          city: p.city || 'Chennai',
          latitude: p.latitude ?? '',
          longitude: p.longitude ?? '',
        });
      })
      .catch(() => {
        // Ignore offline/test fetch errors
      });
    return () => {
      active = false;
    };
  }, [token]);

  const captureBrowserGps = () => {
    if (!navigator.geolocation) {
      addToast({
        title: 'Geolocation unavailable',
        description: 'Your browser does not support GPS location capture.',
        variant: 'error',
      });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((prev) => ({
          ...prev,
          latitude: pos.coords.latitude.toFixed(6),
          longitude: pos.coords.longitude.toFixed(6),
        }));
        setLocating(false);
        addToast({
          title: 'GPS location captured',
          description: `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`,
          variant: 'success',
        });
      },
      (err) => {
        setLocating(false);
        addToast({
          title: 'GPS permission needed',
          description: err.message || 'Allow location access to capture your shop coordinates.',
          variant: 'warning',
        });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleVerificationSubmit = async (e) => {
    e.preventDefault();
    if (!form.latitude || !form.longitude) {
      addToast({
        title: 'GPS location required',
        description: 'Please capture your current shop GPS coordinates first.',
        variant: 'error',
      });
      return;
    }
    if (!licenceDoc || !shopPhoto) {
      addToast({
        title: 'Documents required',
        description: 'Please upload your drug licence document and capture a live shop photo.',
        variant: 'error',
      });
      return;
    }

    setSubmitting(true);
    try {
      const body = new FormData();
      Object.entries(form).forEach(([k, v]) => body.append(k, String(v)));
      body.append('photoSource', photoSource);
      body.append('licenceDocument', licenceDoc);
      body.append('shopPhoto', shopPhoto);

      const res = await fetch(`${API_BASE_URL}/api/owner/pharmacy`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body,
      });
      const rawText = await res.text();
      let data = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error(`Server returned an unexpected response (${res.status}). Please retry.`);
      }
      if (!res.ok) {
        throw new Error(data.error || 'Submission failed');
      }
      setPharmacy(data.pharmacy);
      addToast({
        title: 'Verification submitted',
        description: `Status: ${data.pharmacy.status}. EXIF flag: ${data.pharmacy.exif_flag}.`,
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Submission error',
        description: err.message || 'Could not submit pharmacy verification.',
        variant: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const filteredRows = (dashboardStats.stockRows || []).filter(
    (r) => !search || r.medicine.toLowerCase().includes(search.toLowerCase())
  );

  const columns = [
    { key: 'medicine', label: 'Medicine', sortable: true },
    { key: 'batch', label: 'Batch', sortable: true },
    { key: 'expiry', label: 'Expiry Date', sortable: true },
    { key: 'units', label: 'In Stock', sortable: true },
    {
      key: 'status',
      label: 'Alert Status',
      render: (row) => <Badge variant={row.status} />,
    },
  ];

  const showSubmissionForm = !pharmacy || pharmacy.status === 'rejected' || pharmacy.status === 'pending';

  return (
    <DashboardLayout
      roleLabel="Pharmacy Owner"
      userName={user?.fullName || 'Pharmacy Owner'}
      navItems={OWNER_NAV}
      searchValue={search}
      onSearchChange={setSearch}
      notifications={notifications}
    >
      {isProfileView ? (
        <section id="owner-profile">
          <CustomerProfileSection
            apiPrefix="/api/owner"
            idLabel="Owner ID"
            fallbackTitle="Pharmacy Owner Profile"
            showAccountActions={false}
          />
        </section>
      ) : (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        {isOverview && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
          }}
        >
          <div>
            <h1 style={{ fontSize: 'var(--mf-text-2xl)' }}>Owner Dashboard</h1>
            <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
              Overview of your pharmacy metrics, sales performance, and daily operations.
            </p>
          </div>
          <Button
            variant="primary"
            leftIcon={<Plus size={16} />}
            onClick={() => setRestockOpen(true)}
          >
            Order from supplier
          </Button>
        </div>
        )}

        {isVerification && (
        <Card id="verification">
          <CardHeader>
            <div>
              <CardTitle>Pharmacy Verification</CardTitle>
              <CardDescription>
                Submit your drug licence, GSTIN, live shop photo, and current browser GPS coordinates.
              </CardDescription>
            </div>
            {pharmacy && <Badge variant={pharmacy.status}>{pharmacy.status}</Badge>}
          </CardHeader>
          <CardContent>
            {pharmacy?.status === 'verified' && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  padding: '12px 16px',
                  borderRadius: 'var(--mf-radius-md)',
                  backgroundColor: 'var(--mf-success-bg)',
                  color: 'var(--mf-success-text)',
                }}
              >
                <CheckCircle2 size={18} />
                <span>
                  <strong>{pharmacy.name}</strong> is verified and live in customer search, reservations, and AI assistant results.
                </span>
              </div>
            )}

            {pharmacy?.status === 'rejected' && (
              <div
                role="alert"
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '12px 16px',
                  marginBottom: '16px',
                  borderRadius: 'var(--mf-radius-md)',
                  backgroundColor: 'var(--mf-danger-bg)',
                  color: 'var(--mf-danger-text)',
                }}
              >
                <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <div style={{ fontWeight: 600 }}>Verification Rejected</div>
                  <div style={{ fontSize: 'var(--mf-text-sm)', marginTop: '2px' }}>
                    Reason: {pharmacy.rejection_reason || 'Please review your documents and resubmit.'}
                  </div>
                </div>
              </div>
            )}

            {showSubmissionForm && (
              <form
                onSubmit={handleVerificationSubmit}
                style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}
              >
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: '14px',
                  }}
                >
                  <Input
                    label="Pharmacy Name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Apollo Care Pharmacy"
                    required
                  />
                  <Input
                    label="Drug Licence Number"
                    value={form.drugLicenceNo}
                    onChange={(e) => setForm({ ...form, drugLicenceNo: e.target.value })}
                    placeholder="TN-CHN-2026-1001"
                    required
                  />
                  <Input
                    label="GSTIN"
                    value={form.gstin}
                    onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                    placeholder="33AAACA1234A1Z5"
                    required
                  />
                  <Input
                    label="Phone"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="+91-98401-10001"
                    required
                  />
                  <Input
                    label="Address"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="42 Cathedral Road, Gopalapuram"
                    required
                  />
                  <Input
                    label="City"
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="Chennai"
                    required
                  />
                </div>

                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'flex-end',
                    gap: '12px',
                    padding: '12px',
                    borderRadius: 'var(--mf-radius-md)',
                    border: '1px solid var(--mf-border)',
                  }}
                >
                  <Input
                    label="Submitted GPS Latitude"
                    value={form.latitude}
                    onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                    placeholder="13.049800"
                    required
                  />
                  <Input
                    label="Submitted GPS Longitude"
                    value={form.longitude}
                    onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                    placeholder="80.256500"
                    required
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    leftIcon={<MapPin size={16} />}
                    onClick={captureBrowserGps}
                    disabled={locating}
                  >
                    {locating ? 'Getting GPS...' : 'Use Current GPS'}
                  </Button>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                    gap: '16px',
                  }}
                >
                  <FileUpload
                    label="Drug Licence Document (Image or PDF)"
                    accept="image/*,.pdf"
                    onFileSelect={setLicenceDoc}
                  />
                  <CameraCapture
                    label="Live Shop Photo (Camera preferred; gallery fallback flagged)"
                    onCapture={(payload, meta) => {
                      setPhotoSource(meta?.source || 'camera');
                      if (meta?.file) {
                        setShopPhoto(meta.file);
                      } else if (payload instanceof File) {
                        setShopPhoto(payload);
                      }
                    }}
                  />
                </div>

                <p style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                  Note: EXIF GPS metadata from the shop photo is a supporting check only and can be faked. An admin reviews all documents and makes the final verification decision.
                </p>

                <div>
                  <Button type="submit" variant="primary" disabled={submitting}>
                    {submitting
                      ? 'Submitting...'
                      : pharmacy?.status === 'rejected'
                        ? 'Resubmit for Verification'
                        : 'Submit for Verification'}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
        )}

        {isOverview && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '16px',
          }}
        >
          <Card compact>
            <CardDescription>Total SKUs</CardDescription>
            <div style={{ fontSize: 'var(--mf-text-2xl)', fontWeight: 700, marginTop: '4px' }}>
              {dashboardStats.stockCount}
            </div>
          </Card>
          <Card compact>
            <CardDescription>Low-Stock Alerts</CardDescription>
            <div style={{ fontSize: 'var(--mf-text-2xl)', fontWeight: 700, marginTop: '4px', color: 'var(--mf-warning-text)' }}>
              {dashboardStats.lowStockCount}
            </div>
          </Card>
          <Card compact>
            <CardDescription>24h Active Holds</CardDescription>
            <div style={{ fontSize: 'var(--mf-text-2xl)', fontWeight: 700, marginTop: '4px' }}>
              {dashboardStats.activeHoldsCount}
            </div>
          </Card>
          <Card compact>
            <CardDescription>7-Day Forecast</CardDescription>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px', fontSize: 'var(--mf-text-lg)', fontWeight: 600 }}>
              <TrendingUp size={18} style={{ color: 'var(--mf-primary-text)' }} />
              <span>{dashboardStats.forecastLabel}</span>
            </div>
          </Card>
        </div>
        )}

        {isStock && (
        <>
        <Card id="fast-stock">
          <CardHeader>
            <div>
              <CardTitle>Fast Barcode Stock Entry</CardTitle>
              <CardDescription>
                Scan a medicine barcode with your camera or enter details to add/increase batch stock.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
              <BarcodeScanner
                onScan={async (code) => {
                  setQuickForm((prev) => ({ ...prev, barcode: code }));
                  const found = await lookupMedicine({ barcode: code });
                  if (found[0]) {
                    setQuickForm((prev) => ({
                      ...prev,
                      barcode: code,
                      medicineId: String(found[0].id),
                      name: found[0].name,
                      strength: found[0].strength || '500mg',
                      unitPrice: String(found[0].mrp || '32'),
                    }));
                    addToast({ title: `Found ${found[0].name}`, variant: 'success' });
                  } else {
                    addToast({ title: `Barcode ${code} scanned`, description: 'Enter medicine name to create & stock.', variant: 'info' });
                  }
                }}
              />
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    const res = await fetch(`${API_BASE_URL}/api/owner/stock/quick-add`, {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify(quickForm),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Could not add stock');
                    addToast({ title: 'Stock updated', description: `Batch ${data.stock.batch_no} saved.`, variant: 'success' });
                    loadReorderData();
                  } catch (err) {
                    addToast({ title: 'Stock entry failed', description: err.message, variant: 'error' });
                  }
                }}
                style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}
              >
                <Input
                  label="Barcode"
                  value={quickForm.barcode}
                  onChange={(e) => setQuickForm({ ...quickForm, barcode: e.target.value })}
                  placeholder="8901234567890"
                />
                <Input
                  label="Medicine Name"
                  value={quickForm.name}
                  onChange={(e) => setQuickForm({ ...quickForm, name: e.target.value, medicineId: '' })}
                  placeholder="Paracetamol"
                  required={!quickForm.medicineId}
                />
                <Input
                  label="Batch No."
                  value={quickForm.batchNo}
                  onChange={(e) => setQuickForm({ ...quickForm, batchNo: e.target.value })}
                  placeholder="B-2026-01"
                  required
                />
                <Input
                  label="Quantity"
                  type="number"
                  min={1}
                  value={quickForm.quantity}
                  onChange={(e) => setQuickForm({ ...quickForm, quantity: e.target.value })}
                  required
                />
                <Input
                  label="Unit Price (Rs.)"
                  type="number"
                  step="0.01"
                  value={quickForm.unitPrice}
                  onChange={(e) => setQuickForm({ ...quickForm, unitPrice: e.target.value })}
                  required
                />
                <Input
                  label="Expiry Date"
                  type="date"
                  value={quickForm.expiryDate}
                  onChange={(e) => setQuickForm({ ...quickForm, expiryDate: e.target.value })}
                  required
                />
                <div style={{ gridColumn: '1 / -1' }}>
                  <Button type="submit" variant="primary">Add / Increase Stock</Button>
                </div>
              </form>
            </div>
          </CardContent>
        </Card>

        <Card id="pos">
          <CardHeader>
            <div>
              <CardTitle>Point of Sale (POS)</CardTitle>
              <CardDescription>
                Scan or search items, record sale (FEFO batch deduction), and print or download bill PDF.
              </CardDescription>
            </div>
            <ShoppingCart size={20} style={{ color: 'var(--mf-primary-text)' }} />
          </CardHeader>
          <CardContent>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <div style={{ flex: 1, minWidth: '200px' }}>
                  <Input
                    label="Search medicine or barcode"
                    value={posSearch}
                    onChange={(e) => setPosSearch(e.target.value)}
                    placeholder="Paracetamol or 890..."
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={async () => {
                    const meds = await lookupMedicine({ q: posSearch });
                    setPosMatches(meds);
                  }}
                >
                  Find Item
                </Button>
              </div>

              {posMatches.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {posMatches.slice(0, 6).map((m) => (
                    <Button
                      key={m.id}
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={m.available_stock <= 0}
                      onClick={() => {
                        setPosCart((prev) => {
                          const existing = prev.find((c) => c.medicineId === m.id);
                          if (existing) {
                            return prev.map((c) =>
                              c.medicineId === m.id ? { ...c, quantity: c.quantity + 1 } : c
                            );
                          }
                          return [
                            ...prev,
                            {
                              medicineId: m.id,
                              name: m.name,
                              unitPrice: Number(m.mrp),
                              quantity: 1,
                            },
                          ];
                        });
                      }}
                    >
                      + {m.name} (Stock: {m.available_stock})
                    </Button>
                  ))}
                </div>
              )}

              {posCart.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <Input
                    label="Customer Name"
                    value={posCustomer}
                    onChange={(e) => setPosCustomer(e.target.value)}
                  />
                  {posCart.map((c) => (
                    <div
                      key={c.medicineId}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '8px 10px',
                        border: '1px solid var(--mf-border)',
                        borderRadius: 'var(--mf-radius-sm)',
                      }}
                    >
                      <span>{c.name} — Rs. {c.unitPrice.toFixed(2)}</span>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <Input
                          type="number"
                          min={1}
                          value={c.quantity}
                          onChange={(e) =>
                            setPosCart((prev) =>
                              prev.map((row) =>
                                row.medicineId === c.medicineId
                                  ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) }
                                  : row
                              )
                            )
                          }
                          style={{ width: '70px' }}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setPosCart((prev) => prev.filter((r) => r.medicineId !== c.medicineId))}
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="primary"
                    onClick={async () => {
                      try {
                        const res = await fetch(`${API_BASE_URL}/api/owner/pos/sales`, {
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${token}`,
                          },
                          body: JSON.stringify({ customerName: posCustomer, items: posCart }),
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || 'Sale failed');
                        setLastBill(data);
                        setPosCart([]);
                        addToast({ title: `Sale recorded (${data.sale.bill_no})`, variant: 'success' });
                        loadReorderData();
                      } catch (err) {
                        addToast({ title: 'Sale error', description: err.message, variant: 'error' });
                      }
                    }}
                  >
                    Record Sale (FEFO)
                  </Button>
                </div>
              )}

              {lastBill && (
                <div
                  style={{
                    padding: '12px',
                    borderRadius: 'var(--mf-radius-md)',
                    border: '1px solid var(--mf-border)',
                  }}
                >
                  <div style={{ fontWeight: 700 }}>Bill #{lastBill.sale.bill_no} — Rs. {Number(lastBill.sale.total_amount).toFixed(2)}</div>
                  <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
                    <Button size="sm" variant="secondary" leftIcon={<Printer size={14} />} onClick={() => window.print()}>
                      Print Bill
                    </Button>
                    <Button size="sm" variant="primary" leftIcon={<Download size={14} />} onClick={() => downloadBillPdf(lastBill)}>
                      Download PDF
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
        </>
        )}

        {isOverview && (
        <Card id="sales-report">
          <CardHeader>
            <div>
              <CardTitle>Sales Report</CardTitle>
              <CardDescription>
                Daily, weekly, and monthly revenue & units sold (automatically feeds AI demand forecast).
              </CardDescription>
            </div>
            <Tabs
              value={reportPeriod}
              onChange={setReportPeriod}
              tabs={[
                { value: 'daily', label: 'Daily' },
                { value: 'weekly', label: 'Weekly' },
                { value: 'monthly', label: 'Monthly' },
              ]}
            />
          </CardHeader>
          <CardContent>
            <div style={{ fontSize: 'var(--mf-text-sm)', marginBottom: '12px' }}>
              <strong>Revenue:</strong> Rs. {Number(salesReport.summary?.totalRevenue || 0).toFixed(2)} •{' '}
              <strong>Units Sold:</strong> {salesReport.summary?.totalUnits || 0} •{' '}
              <strong>Bills:</strong> {salesReport.summary?.totalBills || 0}
            </div>
            <div style={{ width: '100%', height: '220px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={salesReport.series || []}>
                  <XAxis dataKey="label" />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="revenue" fill="#0f766e" name="Revenue (Rs.)" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
        )}

        {isReservations && (
        <Card id="reservations">
          <CardHeader>
            <div>
              <CardTitle>Store Pickup Reservations</CardTitle>
              <CardDescription>
                Manage customer in-store pickup reservations. Home delivery orders are in the Delivery Orders tab.
              </CardDescription>
            </div>
            <Badge variant="pending" showIcon={false}>
              {ownerReservations.filter((r) => !r.delivery_requested).length}
            </Badge>
          </CardHeader>
          <CardContent>
            {(() => {
              const groupRows = (list) =>
                Object.values(
                  list.reduce((acc, row) => {
                    const key = row.order_group_id || `single-${row.id}`;
                    if (!acc[key]) {
                      acc[key] = { ...row, itemsSummary: [`${row.medicine_name} × ${row.quantity}`] };
                    } else {
                      acc[key].itemsSummary.push(`${row.medicine_name} × ${row.quantity}`);
                    }
                    return acc;
                  }, {})
                );
              const pickupReservations = groupRows(ownerReservations.filter((r) => !r.delivery_requested));
              if (pickupReservations.length === 0) {
                return (
                  <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                    No store pickup reservations yet.
                  </p>
                );
              }
              const queryText = reservationCustomerSearch.trim().toLowerCase();
              const filteredReservations =
                queryText && queryText !== 'cust-'
                  ? pickupReservations.filter((r) =>
                      [
                        r.customer_unique_id,
                        r.customer_name,
                        r.pickup_code,
                        r.customer_phone,
                      ]
                        .filter(Boolean)
                        .some((val) => String(val).toLowerCase().includes(queryText))
                    )
                  : pickupReservations;

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: '240px' }}>
                      <Input
                        label="Search by Customer ID"
                        placeholder="CUST-16-01"
                        value={reservationCustomerSearch}
                        onChange={(e) =>
                          setReservationCustomerSearch(formatCustomerIdSearch(e.target.value))
                        }
                      />
                    </div>
                    {reservationCustomerSearch && reservationCustomerSearch !== 'CUST-' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setReservationCustomerSearch('CUST-')}
                      >
                        Clear
                      </Button>
                    )}
                  </div>

                  {filteredReservations.length === 0 ? (
                    <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                      No pickup reservations found for &quot;{reservationCustomerSearch}&quot;.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {filteredReservations.map((r) => (
                        <div
                          key={r.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '10px',
                            padding: '10px 12px',
                            border: '1px solid var(--mf-border)',
                            borderRadius: 'var(--mf-radius-md)',
                          }}
                        >
                          <div style={{ fontSize: 'var(--mf-text-xs)' }}>
                            <div style={{ fontWeight: 600 }}>
                              {r.pickup_code} — {(r.itemsSummary || [`${r.medicine_name} × ${r.quantity}`]).join(', ')} ({r.customer_name}
                              {r.customer_unique_id ? ` • ${r.customer_unique_id}` : ''})
                            </div>
                            <div style={{ color: 'var(--mf-text-muted)' }}>
                              Status: {r.status.replace(/_/g, ' ')} • Store Pickup •{' '}
                              {String(r.payment_method || 'pay_at_store').toUpperCase().replace(/_/g, ' ')}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            {r.status === 'reserved' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={async () => {
                                  await fetch(`${API_BASE_URL}/api/owner/reservations/${r.id}/status`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                    body: JSON.stringify({ status: 'ready_for_pickup' }),
                                  });
                                  loadReorderData();
                                }}
                              >
                                Mark Ready
                              </Button>
                            )}
                            {['reserved', 'ready_for_pickup'].includes(r.status) && (
                              <>
                                <Button
                                  size="sm"
                                  variant="primary"
                                  onClick={async () => {
                                    await fetch(`${API_BASE_URL}/api/owner/reservations/${r.id}/status`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                      body: JSON.stringify({ status: 'collected' }),
                                    });
                                    loadReorderData();
                                  }}
                                >
                                  Mark Collected
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={async () => {
                                    await fetch(`${API_BASE_URL}/api/owner/reservations/${r.id}/status`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                      body: JSON.stringify({ status: 'cancelled' }),
                                    });
                                    addToast({ title: 'Reservation cancelled', variant: 'info' });
                                    loadReorderData();
                                  }}
                                >
                                  Cancel
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </CardContent>
        </Card>
        )}

        {isDeliveryOrders && (
        <Card id="delivery-orders">
          <CardHeader>
            <div>
              <CardTitle>Home Delivery Orders</CardTitle>
              <CardDescription>
                Track customer delivery locations, payment status, and OTP handoff in a compact order view.
              </CardDescription>
            </div>
            <Badge variant="pending" showIcon={false}>
              {
                Object.values(
                  ownerReservations
                    .filter(
                      (r) =>
                        r.delivery_requested &&
                        !['delivered', 'declined'].includes(r.delivery_status || 'requested') &&
                        r.status !== 'cancelled'
                    )
                    .reduce((acc, row) => {
                      acc[row.order_group_id || `single-${row.id}`] = true;
                      return acc;
                    }, {})
                ).length
              }
            </Badge>
          </CardHeader>
          <CardContent>
            {(() => {
              const deliveryOrders = Object.values(
                ownerReservations
                  .filter(
                    (r) =>
                      r.delivery_requested &&
                      !['delivered', 'declined'].includes(r.delivery_status || 'requested') &&
                      r.status !== 'cancelled'
                  )
                  .reduce((acc, row) => {
                    const key = row.order_group_id || `single-${row.id}`;
                    const itemObj = {
                      id: row.id,
                      medicine_name: row.medicine_name,
                      strength: row.strength || '',
                      quantity: row.quantity,
                      batch_no: row.batch_no || null,
                      expiry_date: row.expiry_date || null,
                      unit_price: row.unit_price || null,
                    };
                    if (!acc[key]) {
                      acc[key] = {
                        ...row,
                        itemsSummary: [`${row.medicine_name} × ${row.quantity}`],
                        itemsList: [itemObj],
                      };
                    } else {
                      acc[key].itemsSummary.push(`${row.medicine_name} × ${row.quantity}`);
                      acc[key].itemsList.push(itemObj);
                    }
                    return acc;
                  }, {})
              );
              const queryText = reservationCustomerSearch.trim().toLowerCase();
              const filteredOrders = deliveryOrders
                .filter((r) => {
                  const ds = r.delivery_status || 'requested';
                  if (deliveryOrderFilter === 'requested') return ds === 'requested';
                  if (deliveryOrderFilter === 'active') return ['accepted', 'out_for_delivery'].includes(ds);
                  return true;
                })
                .filter((r) => {
                  if (!queryText || queryText === 'cust-') return true;
                  return [r.customer_unique_id, r.customer_name, r.pickup_code, r.delivery_phone, r.customer_phone]
                    .filter(Boolean)
                    .some((val) => String(val).toLowerCase().includes(queryText));
                });

              const deliverySteps = [
                { key: 'requested', label: 'Ordered' },
                { key: 'accepted', label: 'Accepted' },
                { key: 'out_for_delivery', label: 'Out for Delivery' },
                { key: 'delivered', label: 'Delivered' },
              ];

              const getStepIndex = (ds) => {
                if (ds === 'delivered') return 3;
                if (ds === 'out_for_delivery') return 2;
                if (ds === 'accepted') return 1;
                return 0;
              };

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', flexWrap: 'wrap', justifyContent: 'space-between' }}>
                    <div style={{ flex: 1, minWidth: '220px', maxWidth: '340px' }}>
                      <Input
                        label="Search Order / Customer ID"
                        placeholder="CUST-16-01 or MF-..."
                        value={reservationCustomerSearch}
                        onChange={(e) => setReservationCustomerSearch(formatCustomerIdSearch(e.target.value))}
                      />
                    </div>
                    <Tabs
                      value={deliveryOrderFilter}
                      onChange={setDeliveryOrderFilter}
                      tabs={[
                        { value: 'to_deliver', label: `To Deliver (${deliveryOrders.length})` },
                        { value: 'requested', label: `New (${deliveryOrders.filter((r) => (r.delivery_status || 'requested') === 'requested').length})` },
                        { value: 'active', label: `Active (${deliveryOrders.filter((r) => ['accepted', 'out_for_delivery'].includes(r.delivery_status)).length})` },
                      ]}
                    />
                  </div>

                  {filteredOrders.length === 0 ? (
                    <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                      No home delivery orders in this view.
                    </p>
                  ) : (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
                        gap: '12px',
                      }}
                    >
                      {filteredOrders.map((r) => {
                        const ds = r.delivery_status || 'requested';
                        const isDeclined = ds === 'declined';
                        const activeStep = getStepIndex(ds);
                        const mapsUrl =
                          r.delivery_lat && r.delivery_lng
                            ? `https://www.google.com/maps/search/?api=1&query=${r.delivery_lat},${r.delivery_lng}`
                            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.delivery_address || '')}`;

                        return (
                          <div
                            key={r.id}
                            style={{
                              border: '1px solid var(--mf-border)',
                              borderRadius: 'var(--mf-radius-lg)',
                              padding: '14px',
                              background: 'var(--mf-surface)',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '10px',
                            }}
                          >
                            {/* Compact Flipkart-style Order Header */}
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                              <div>
                                <div style={{ fontSize: 'var(--mf-text-sm)', fontWeight: 700 }}>
                                  {r.pickup_code}
                                </div>
                                <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                                  {r.customer_name}
                                  {r.customer_unique_id ? ` • ${r.customer_unique_id}` : ''}
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                <Badge variant={r.payment_status === 'paid' ? 'verified' : 'pending'} showIcon={false}>
                                  {String(r.payment_method || 'cod').toUpperCase().replace(/_/g, ' ')} • {r.payment_status || 'pending'}
                                </Badge>
                                <Badge
                                  variant={ds === 'delivered' ? 'verified' : isDeclined ? 'warning' : 'pending'}
                                  showIcon={false}
                                >
                                  {ds.replace(/_/g, ' ')}
                                </Badge>
                              </div>
                            </div>

                            {/* Item & Time Slot (Line-by-Line) */}
                            <div
                              style={{
                                padding: '8px 10px',
                                borderRadius: 'var(--mf-radius-md)',
                                background: 'var(--mf-surface-subtle, rgba(255,255,255,0.03))',
                                border: '1px solid var(--mf-border)',
                                fontSize: 'var(--mf-text-xs)',
                              }}
                            >
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                {(r.itemsList || [{ id: r.id, medicine_name: r.medicine_name, strength: r.strength, quantity: r.quantity }]).map((item, idx) => (
                                  <div
                                    key={item.id || idx}
                                    style={{
                                      display: 'flex',
                                      justifyContent: 'space-between',
                                      alignItems: 'center',
                                      fontWeight: 600,
                                      fontSize: 'var(--mf-text-sm)',
                                    }}
                                  >
                                    <span>
                                      {idx + 1}. {item.medicine_name} {item.strength || ''}
                                    </span>
                                    <Badge variant="pending" showIcon={false}>
                                      × {item.quantity}
                                    </Badge>
                                  </div>
                                ))}
                              </div>
                              <div style={{ color: 'var(--mf-text-muted)', marginTop: '6px' }}>
                                Slot: {r.delivery_preferred_time || 'Anytime'} • Delivery Fee: Rs. 0.00 (Free)
                              </div>
                            </div>

                            {/* Flipkart-style 4-Step Progress Tracker */}
                            {!isDeclined && (
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '4px', padding: '4px 0' }}>
                                {deliverySteps.map((st, idx) => {
                                  const done = idx <= activeStep;
                                  return (
                                    <div key={st.key} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                                      <div
                                        style={{
                                          width: '100%',
                                          height: '4px',
                                          borderRadius: '999px',
                                          background: done ? 'var(--mf-primary)' : 'var(--mf-border)',
                                        }}
                                      />
                                      <span
                                        style={{
                                          fontSize: '10px',
                                          fontWeight: done ? 700 : 500,
                                          color: done ? 'var(--mf-primary-text)' : 'var(--mf-text-muted)',
                                          textAlign: 'center',
                                        }}
                                      >
                                        {st.label}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Compact Delivery Address & Location Box */}
                            <div
                              style={{
                                fontSize: 'var(--mf-text-xs)',
                                color: 'var(--mf-text-muted)',
                                borderTop: '1px dashed var(--mf-border)',
                                paddingTop: '8px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '4px',
                              }}
                            >
                              <div>
                                <strong style={{ color: 'var(--mf-text)' }}>Address:</strong> {r.delivery_address}
                              </div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                                <span>
                                  <strong style={{ color: 'var(--mf-text)' }}>Phone:</strong> {r.delivery_phone || r.customer_phone || 'N/A'}
                                </span>
                                <a
                                  href={mapsUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    color: 'var(--mf-primary-text)',
                                    fontWeight: 600,
                                    textDecoration: 'underline',
                                  }}
                                >
                                  <MapPin size={12} /> Open Location Map
                                </a>
                              </div>
                            </div>

                            {/* Action Buttons */}
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: 'auto', paddingTop: '4px' }}>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setInspectOrderTarget(r);
                                  setCheckedMedIds({});
                                }}
                              >
                                Inspect Medicines
                              </Button>
                              {ds === 'requested' && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    onClick={async () => {
                                      await fetch(`${API_BASE_URL}/api/owner/reservations/${r.id}/delivery`, {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                        body: JSON.stringify({ decision: 'accepted' }),
                                      });
                                      addToast({ title: 'Delivery accepted', variant: 'success' });
                                      loadReorderData();
                                    }}
                                  >
                                    Accept Order
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={async () => {
                                      await fetch(`${API_BASE_URL}/api/owner/reservations/${r.id}/delivery`, {
                                        method: 'POST',
                                        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                        body: JSON.stringify({ decision: 'declined' }),
                                      });
                                      loadReorderData();
                                    }}
                                  >
                                    Decline
                                  </Button>
                                </>
                              )}
                              {ds === 'accepted' && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={async () => {
                                    await fetch(`${API_BASE_URL}/api/owner/reservations/${r.id}/delivery`, {
                                      method: 'POST',
                                      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                      body: JSON.stringify({ decision: 'out_for_delivery' }),
                                    });
                                    addToast({ title: 'Marked Out for Delivery', variant: 'success' });
                                    loadReorderData();
                                  }}
                                >
                                  Out for Delivery
                                </Button>
                              )}
                              {['accepted', 'out_for_delivery'].includes(ds) && (
                                <>
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    onClick={() => {
                                      setDeliveryOtpTarget(r);
                                      setDeliveryOtpInput('');
                                    }}
                                  >
                                    Verify Customer OTP &amp; Deliver
                                  </Button>
                                  {r.status !== 'cancelled' && (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={async () => {
                                        await fetch(`${API_BASE_URL}/api/owner/reservations/${r.id}/status`, {
                                          method: 'POST',
                                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                                          body: JSON.stringify({ status: 'cancelled' }),
                                        });
                                        addToast({ title: 'Order cancelled', variant: 'info' });
                                        loadReorderData();
                                      }}
                                    >
                                      Cancel Order
                                    </Button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}
          </CardContent>
        </Card>
        )}

        {isStock && (
        <>
        <Card id="stock">
          <CardHeader>
            <div>
              <CardTitle>Batch & Stock Inventory</CardTitle>
              <CardDescription>Sorted by units remaining or expiry date.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Table columns={columns} data={filteredRows} initialSort={{ key: 'units', direction: 'asc' }} />
          </CardContent>
        </Card>

        <Card id="near-expiry">
          <CardHeader>
            <div>
              <CardTitle>Near-Expiry Batches</CardTitle>
              <CardDescription>
                Batches expiring within 30, 60, or 90 days with recommended actions.
              </CardDescription>
            </div>
            <Tabs
              value={nearExpiryDays}
              onChange={setNearExpiryDays}
              tabs={[
                { value: '15', label: '15 days' },
                { value: '30', label: '30 days' },
                { value: '60', label: '60 days' },
                { value: '90', label: '90 days' },
              ]}
            />
          </CardHeader>
          <CardContent>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'flex-end',
                gap: '12px',
                padding: '12px',
                marginBottom: '14px',
                borderRadius: 'var(--mf-radius-md)',
                border: '1px solid var(--mf-border)',
                backgroundColor: 'var(--mf-surface-subtle, var(--mf-bg))',
              }}
            >
              <div style={{ minWidth: '150px', flex: '1 1 150px' }}>
                <Input
                  label="Email Expiry Alert (days)"
                  type="number"
                  min={1}
                  max={365}
                  value={alertExpiryDays}
                  onChange={(e) => setAlertExpiryDays(e.target.value)}
                />
              </div>
              <div style={{ minWidth: '150px', flex: '1 1 150px' }}>
                <Input
                  label="Low-Stock Threshold (units)"
                  type="number"
                  min={1}
                  max={1000}
                  value={alertLowStockThreshold}
                  onChange={(e) => setAlertLowStockThreshold(e.target.value)}
                />
              </div>
              <label
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: 'var(--mf-text-xs)',
                  color: 'var(--mf-text)',
                  paddingBottom: '10px',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={emailAlertsEnabled}
                  onChange={(e) => setEmailAlertsEnabled(e.target.checked)}
                />
                <span>Send Email Alerts</span>
              </label>
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={savingAlertSettings}
                onClick={async () => {
                  setSavingAlertSettings(true);
                  try {
                    const res = await fetch(`${API_BASE_URL}/api/owner/alert-settings`, {
                      method: 'PUT',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      credentials: 'include',
                      body: JSON.stringify({
                        expiryAlertDays: Number(alertExpiryDays) || 30,
                        lowStockAlertThreshold: Number(alertLowStockThreshold) || 10,
                        emailAlertsEnabled,
                      }),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'Could not save alert settings');
                    setNearExpiryDays(String(data.expiryAlertDays));
                    addToast({
                      title: 'Alert settings saved',
                      description: `Email alerts set to ${data.expiryAlertDays} days before expiry & ≤${data.lowStockAlertThreshold} units low stock.`,
                      variant: 'success',
                    });
                  } catch (err) {
                    addToast({
                      title: 'Save failed',
                      description: err.message || 'Could not update alert settings.',
                      variant: 'error',
                    });
                  } finally {
                    setSavingAlertSettings(false);
                  }
                }}
              >
                {savingAlertSettings ? 'Saving...' : 'Save Alert Settings'}
              </Button>
            </div>
            {nearExpiryItems.length === 0 ? (
              <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                No active batches expiring within {nearExpiryDays} days.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {nearExpiryItems.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: 'var(--mf-radius-md)',
                      border: '1px solid var(--mf-border)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600 }}>
                        {item.medicine_name} ({item.strength}) — Batch {item.batch_no}
                      </div>
                      <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                        Expires in {item.days_remaining} days ({String(item.expiry_date).slice(0, 10)}) • Qty: {item.quantity} • Purchase: Rs. {Number(item.purchase_price || 0).toFixed(2)}
                      </div>
                    </div>
                    <Badge variant="near-expiry" showIcon={false}>
                      {item.suggestedAction}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        </>
        )}

        {isSupplierOrders && (
        <>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h2 style={{ fontSize: 'var(--mf-text-xl)' }}>Supplier Orders &amp; AI Reorder</h2>
            <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
              Compare suppliers, request quotes, and manage purchase orders.
            </p>
          </div>
          <Button
            variant="primary"
            leftIcon={<Plus size={16} />}
            onClick={() => setRestockOpen(true)}
          >
            Order from supplier
          </Button>
        </div>

        <Card id="supplier-catalogues">
          <CardHeader>
            <div>
              <CardTitle>Suppliers &amp; Medicine Catalogue</CardTitle>
              <CardDescription>
                Click any supplier card to open their full medicine catalogue on a dedicated page and place an order.
              </CardDescription>
            </div>
            <Badge variant="verified" showIcon={false}>
              {allSuppliers.length} suppliers
            </Badge>
          </CardHeader>
          <CardContent>
            {allSuppliers.length === 0 ? (
              <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                No approved suppliers available yet.
              </p>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                  gap: '16px',
                }}
              >
                {allSuppliers.map((sup) => {
                  const photoSrc = sup.avatarUrl
                    ? sup.avatarUrl.startsWith('http')
                      ? sup.avatarUrl
                      : `${API_BASE_URL}${sup.avatarUrl}`
                    : null;
                  const initials = sup.companyName
                    .split(' ')
                    .slice(0, 2)
                    .map((w) => w[0])
                    .join('')
                    .toUpperCase();
                  return (
                    <div
                      key={sup.id}
                      onClick={() => navigate(`/owner#supplier-${sup.id}`)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          navigate(`/owner#supplier-${sup.id}`);
                        }
                      }}
                      style={{
                        borderRadius: 'var(--mf-radius-lg)',
                        border: '1px solid var(--mf-border)',
                        backgroundColor: 'var(--mf-surface)',
                        overflow: 'hidden',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        minHeight: '270px',
                        transition: 'transform 0.15s ease, border-color 0.15s ease',
                      }}
                    >
                      <div
                        style={{
                          height: '132px',
                          background: photoSrc
                            ? 'var(--mf-surface-subtle)'
                            : 'linear-gradient(135deg, #0f766e 0%, #115e59 100%)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          position: 'relative',
                        }}
                      >
                        {photoSrc ? (
                          <img
                            src={photoSrc}
                            alt={sup.companyName}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          />
                        ) : (
                          <div
                            style={{
                              width: '60px',
                              height: '60px',
                              borderRadius: '14px',
                              backgroundColor: 'rgba(255,255,255,0.18)',
                              color: '#ffffff',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 700,
                              fontSize: 'var(--mf-text-xl)',
                              letterSpacing: '0.04em',
                            }}
                          >
                            {initials}
                          </div>
                        )}
                        <span
                          style={{
                            position: 'absolute',
                            top: '10px',
                            right: '10px',
                            padding: '3px 8px',
                            borderRadius: '999px',
                            backgroundColor: 'rgba(0,0,0,0.55)',
                            color: '#ffffff',
                            fontSize: '11px',
                            fontWeight: 600,
                          }}
                        >
                          {sup.uniqueId}
                        </span>
                      </div>

                      <div
                        style={{
                          padding: '14px',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          flex: 1,
                          gap: '12px',
                        }}
                      >
                        <div>
                          <div
                            style={{
                              fontWeight: 700,
                              fontSize: 'var(--mf-text-base)',
                              color: 'var(--mf-text)',
                            }}
                          >
                            {sup.companyName}
                          </div>
                          <div
                            style={{
                              fontSize: 'var(--mf-text-xs)',
                              color: 'var(--mf-text-muted)',
                              marginTop: '4px',
                            }}
                          >
                            {sup.city} • {sup.catalogue?.length || 0} medicines available
                          </div>
                        </div>

                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          fullWidth
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/owner#supplier-${sup.id}`);
                          }}
                        >
                          Inspect Medicines →
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card id="reorder">
          <CardHeader>
            <div>
              <CardTitle>Low-Stock Alerts & AI Reorder</CardTitle>
              <CardDescription>
                AI demand forecast & safety stock suggestions with supplier comparison.
              </CardDescription>
            </div>
            <Badge variant="pending" showIcon={false}>{lowStockItems.length} low</Badge>
          </CardHeader>
          <CardContent>
            {lowStockItems.length === 0 ? (
              <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                No low-stock alerts right now.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {lowStockItems.map((item) => (
                  <div
                    key={item.medicine_id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '10px',
                      padding: '10px 12px',
                      borderRadius: 'var(--mf-radius-md)',
                      border: '1px solid var(--mf-border)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600 }}>{item.medicine_name} ({item.strength})</div>
                      <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                        Stock: {item.current_stock} • Safety Stock: {item.forecast?.safetyStock} • AI Suggested Qty: {item.forecast?.suggestedOrderQty}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setReorderTarget(item);
                        setReorderQty(item.forecast?.suggestedOrderQty || 20);
                      }}
                    >
                      Reorder
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card id="purchase-orders">
          <CardHeader>
            <div>
              <CardTitle>Purchase Orders & Drafts</CardTitle>
              <CardDescription>
                Review auto-drafted orders (never sent automatically), track supplier status, and confirm deliveries.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            {purchaseOrders.length === 0 ? (
              <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                No purchase orders yet.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {purchaseOrders.map((po) => (
                  <div
                    key={po.id}
                    style={{
                      padding: '12px',
                      borderRadius: 'var(--mf-radius-md)',
                      border: '1px solid var(--mf-border)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '10px',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>
                          {po.order_code || `PO #${po.id}`} — {po.supplier_name}
                        </div>
                        <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                          {(po.items || []).map((it) => `${it.medicine_name} × ${it.quantity}`).join(', ')} • Total: Rs. {Number(po.total_amount).toFixed(2)}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <Badge variant={po.stock_applied || po.status === 'delivered' || po.status === 'accepted' ? 'verified' : 'pending'}>
                          {po.stock_applied ? 'Transaction Completed ✓' : po.status}
                        </Badge>
                        {po.status === 'draft' && (
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={async () => {
                              await fetch(`${API_BASE_URL}/api/owner/purchase-orders/${po.id}/send`, {
                                method: 'POST',
                                headers: { Authorization: `Bearer ${token}` },
                              });
                              loadReorderData();
                            }}
                          >
                            Send Draft
                          </Button>
                        )}
                        {po.status === 'quoted' && (
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={async () => {
                              await fetch(`${API_BASE_URL}/api/owner/purchase-orders/${po.id}/accept-quote`, {
                                method: 'POST',
                                headers: { Authorization: `Bearer ${token}` },
                              });
                              loadReorderData();
                            }}
                          >
                            Accept Quote
                          </Button>
                        )}
                        {['accepted', 'dispatched', 'delivered'].includes(po.status) && !po.stock_applied && (
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              setConfirmPo(po);
                              setConfirmDeliveryCode('DEL-');
                              const init = {};
                              (po.items || []).forEach((it) => {
                                init[it.medicine_id] = {
                                  batchNo: `PO-${po.id}-B1`,
                                  expiryDate: '2028-06-30',
                                };
                              });
                              setBatchInputs(init);
                            }}
                          >
                            Enter Code &amp; Complete
                          </Button>
                        )}
                      </div>
                    </div>
                    <OrderTrackingBar status={po.status} stockApplied={po.stock_applied} />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        </>
        )}

        {isSupplierInspect && (() => {
          const activeSupplier = allSuppliers.find(
            (s) => String(s.id) === String(inspectedSupplierId)
          );
          if (!activeSupplier) {
            return (
              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Supplier not found</CardTitle>
                    <CardDescription>Return to the suppliers list to pick a supplier.</CardDescription>
                  </div>
                  <Button variant="secondary" onClick={() => navigate('/owner#purchase-orders')}>
                    ← Back to Suppliers
                  </Button>
                </CardHeader>
              </Card>
            );
          }

          const filteredCatalogue = (activeSupplier.catalogue || []).filter((item) => {
            const q = catalogueSearch.trim().toLowerCase();
            if (!q) return true;
            return (
              item.medicineName.toLowerCase().includes(q) ||
              (item.strength || '').toLowerCase().includes(q)
            );
          });

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setCatalogueSearch('');
                      navigate('/owner#purchase-orders');
                    }}
                  >
                    ← Back to Suppliers
                  </Button>
                  <h1 style={{ fontSize: 'var(--mf-text-2xl)', marginTop: '6px' }}>
                    {activeSupplier.companyName} ({activeSupplier.uniqueId})
                  </h1>
                  <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                    {activeSupplier.city} • {activeSupplier.catalogue?.length || 0} medicines available to order
                  </p>
                </div>
                <div style={{ minWidth: '240px' }}>
                  <Input
                    placeholder="Search medicines in this catalogue..."
                    value={catalogueSearch}
                    onChange={(e) => setCatalogueSearch(e.target.value)}
                  />
                </div>
              </div>

              {filteredCatalogue.length === 0 ? (
                <Card>
                  <CardContent>
                    <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                      No matching medicines found in this supplier&apos;s catalogue.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                    gap: '14px',
                  }}
                >
                  {filteredCatalogue.map((item) => {
                    const qtyKey = `${activeSupplier.id}-${item.medicineId}`;
                    const qtyVal = browseQtyMap[qtyKey] ?? String(Math.max(item.minOrderQty || 1, 20));
                    return (
                      <Card key={item.medicineId} compact>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', height: '100%', justifyContent: 'space-between' }}>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: 'var(--mf-text-base)' }}>
                              {item.medicineName} {item.strength}
                            </div>
                            <div style={{ fontSize: 'var(--mf-text-sm)', fontWeight: 600, color: 'var(--mf-primary-text)', marginTop: '4px' }}>
                              Rs. {item.wholesalePrice.toFixed(2)} / unit
                            </div>
                            <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)', marginTop: '4px' }}>
                              Stock: {item.stockAvailable} • MOQ: {item.minOrderQty} • Delivery: {item.deliveryDays}d
                            </div>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px' }}>
                            <div style={{ width: '90px' }}>
                              <Input
                                label="Qty"
                                type="number"
                                min={item.minOrderQty || 1}
                                value={qtyVal}
                                onChange={(e) =>
                                  setBrowseQtyMap((prev) => ({ ...prev, [qtyKey]: e.target.value }))
                                }
                              />
                            </div>
                            <Button
                              size="sm"
                              variant="primary"
                              fullWidth
                              onClick={async () => {
                                try {
                                  const res = await fetch(`${API_BASE_URL}/api/owner/purchase-orders`, {
                                    method: 'POST',
                                    headers: {
                                      'Content-Type': 'application/json',
                                      Authorization: `Bearer ${token}`,
                                    },
                                    body: JSON.stringify({
                                      supplierId: activeSupplier.id,
                                      items: [
                                        {
                                          medicineId: item.medicineId,
                                          quantity: Math.max(item.minOrderQty || 1, Number(qtyVal) || 1),
                                        },
                                      ],
                                      asDraft: false,
                                    }),
                                  });
                                  const data = await res.json();
                                  if (!res.ok) throw new Error(data.error || 'Order failed');
                                  const orderCode = data.orders?.[0]?.order_code || `PO #${data.orders?.[0]?.id}`;
                                  addToast({
                                    title: `Order Placed (${orderCode})`,
                                    description: `${item.medicineName} ordered from ${activeSupplier.companyName}.`,
                                    variant: 'success',
                                  });
                                  loadReorderData();
                                } catch (err) {
                                  addToast({ title: 'Order failed', description: err.message, variant: 'error' });
                                }
                              }}
                            >
                              Place Order
                            </Button>
                          </div>
                        </div>
                      </Card>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}
      </div>
      )}

      <Modal
        open={Boolean(reorderTarget)}
        onClose={() => setReorderTarget(null)}
        title={`Reorder ${reorderTarget?.medicine_name || ''}`}
        description={`AI suggested quantity: ${reorderTarget?.forecast?.suggestedOrderQty || 20} units. Compare suppliers by price, delivery days, and distance.`}
      >
        {reorderTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <Input
              label="Order Quantity"
              type="number"
              min={1}
              value={reorderQty}
              onChange={(e) => setReorderQty(Number(e.target.value) || 1)}
            />
            {(reorderTarget.suppliers || []).map((sup) => (
              <div
                key={sup.supplierId}
                style={{
                  padding: '10px',
                  borderRadius: 'var(--mf-radius-sm)',
                  border: '1px solid var(--mf-border)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <div style={{ fontSize: 'var(--mf-text-xs)' }}>
                  <div style={{ fontWeight: 600 }}>{sup.companyName}</div>
                  <div>
                    Rs. {sup.wholesalePrice.toFixed(2)} • {sup.expectedDeliveryDays}d delivery • {sup.distanceKm} km
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={async () => {
                    await fetch(`${API_BASE_URL}/api/owner/purchase-orders`, {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify({
                        supplierId: sup.supplierId,
                        items: [{ medicineId: reorderTarget.medicine_id, quantity: reorderQty }],
                      }),
                    });
                    setReorderTarget(null);
                    addToast({ title: 'Purchase order sent', variant: 'success' });
                    loadReorderData();
                  }}
                >
                  Order
                </Button>
              </div>
            ))}
            {(reorderTarget.suppliers || []).length > 1 && (
              <Button
                variant="secondary"
                onClick={async () => {
                  await fetch(`${API_BASE_URL}/api/owner/purchase-orders`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      supplierIds: reorderTarget.suppliers.map((s) => s.supplierId),
                      items: [{ medicineId: reorderTarget.medicine_id, quantity: reorderQty }],
                    }),
                  });
                  setReorderTarget(null);
                  addToast({ title: 'Quotes requested from all suppliers', variant: 'success' });
                  loadReorderData();
                }}
              >
                Request Quotes from All Suppliers
              </Button>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(confirmPo)}
        onClose={() => setConfirmPo(null)}
        title={`Confirm Delivery for ${confirmPo?.order_code || `PO #${confirmPo?.id || ''}`}`}
        description="Enter the Delivery ID shared by the supplier along with batch number and expiry date."
      >
        {confirmPo && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {confirmPo.delivery_code && (
              <Input
                label="Supplier Delivery ID"
                placeholder="DEL-123456"
                value={confirmDeliveryCode}
                onChange={(e) => setConfirmDeliveryCode(e.target.value.toUpperCase())}
                required
              />
            )}
            {(confirmPo.items || []).map((it) => (
              <div key={it.id} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <Input
                  label={`${it.medicine_name} Batch No`}
                  value={batchInputs[it.medicine_id]?.batchNo || ''}
                  onChange={(e) =>
                    setBatchInputs((prev) => ({
                      ...prev,
                      [it.medicine_id]: { ...prev[it.medicine_id], batchNo: e.target.value },
                    }))
                  }
                />
                <Input
                  label="Expiry Date"
                  type="date"
                  value={batchInputs[it.medicine_id]?.expiryDate || '2028-06-30'}
                  onChange={(e) =>
                    setBatchInputs((prev) => ({
                      ...prev,
                      [it.medicine_id]: { ...prev[it.medicine_id], expiryDate: e.target.value },
                    }))
                  }
                />
              </div>
            ))}
            <Button
              variant="primary"
              onClick={async () => {
                try {
                  const batches = (confirmPo.items || []).map((it) => ({
                    medicineId: it.medicine_id,
                    batchNo: batchInputs[it.medicine_id]?.batchNo,
                    expiryDate: batchInputs[it.medicine_id]?.expiryDate,
                  }));
                  const res = await fetch(`${API_BASE_URL}/api/owner/purchase-orders/${confirmPo.id}/confirm-delivery`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      batches,
                      deliveryCode: confirmPo.delivery_code ? confirmDeliveryCode : undefined,
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    throw new Error(data.error || 'Delivery confirmation failed');
                  }
                  setConfirmPo(null);
                  addToast({
                    title: 'Transaction Completed',
                    description: `${confirmPo.order_code || `PO #${confirmPo.id}`} delivery verified and stock updated.`,
                    variant: 'success',
                  });
                  loadReorderData();
                } catch (err) {
                  addToast({
                    title: 'Invalid Delivery ID',
                    description: err.message,
                    variant: 'error',
                  });
                }
              }}
            >
              Confirm &amp; Add to Stock
            </Button>
          </div>
        )}
      </Modal>

      <Modal
        open={restockOpen}
        onClose={() => setRestockOpen(false)}
        title="Order Stock from Linked Supplier"
        description="Orders can only be placed with suppliers linked to your pharmacy. Use the AI Order Agent or select manually."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRestockOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={sendingOrder || !selectedSupplierId || !selectedMedicineId}
              onClick={async () => {
                setSendingOrder(true);
                try {
                  const res = await fetch(`${API_BASE_URL}/api/owner/purchase-orders`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      supplierId: Number(selectedSupplierId),
                      items: [
                        {
                          medicineId: Number(selectedMedicineId),
                          quantity: Math.max(1, Number(orderQuantity) || 1),
                        },
                      ],
                      asDraft: false,
                      notes: aiRecommendation?.reason || 'Ordered from Owner Dashboard',
                    }),
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    throw new Error(data.error || 'Could not send supplier order');
                  }
                  const activeSup = linkedSuppliers.find((s) => String(s.id) === String(selectedSupplierId));
                  setRestockOpen(false);
                  setAiRecommendation(null);
                  addToast({
                    title: 'Order sent to supplier',
                    description: `PO #${data.orders?.[0]?.id || ''} sent to ${activeSup?.companyName || 'supplier'} (${activeSup?.uniqueId || ''}).`,
                    variant: 'success',
                  });
                  loadReorderData();
                } catch (err) {
                  addToast({
                    title: 'Order failed',
                    description: err.message,
                    variant: 'error',
                  });
                } finally {
                  setSendingOrder(false);
                }
              }}
            >
              {sendingOrder ? 'Sending...' : 'Send order to Supplier'}
            </Button>
          </>
        }
      >
        {(() => {
          const activeSupplier = linkedSuppliers.find(
            (s) => String(s.id) === String(selectedSupplierId)
          );
          const catalogue = activeSupplier?.catalogue || [];
          const activeItem = catalogue.find(
            (c) => String(c.medicineId) === String(selectedMedicineId)
          );
          const estTotal = activeItem
            ? (Number(activeItem.wholesalePrice || 0) * Math.max(1, Number(orderQuantity) || 1)).toFixed(2)
            : '0.00';

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div
                style={{
                  padding: '12px',
                  borderRadius: 'var(--mf-radius-md)',
                  border: '1px solid var(--mf-border)',
                  backgroundColor: 'var(--mf-surface-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ fontSize: 'var(--mf-text-xs)', fontWeight: 600 }}>
                  AI Order Agent (Auto-select best linked supplier &amp; stock)
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: '180px' }}>
                    <Input
                      placeholder="e.g. Paracetamol 50 or low stock"
                      value={aiOrderPrompt}
                      onChange={(e) => setAiOrderPrompt(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={aiLoading || linkedSuppliers.length === 0}
                    onClick={async () => {
                      setAiLoading(true);
                      try {
                        const res = await fetch(`${API_BASE_URL}/api/owner/suppliers/ai-recommend`, {
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${token}`,
                          },
                          body: JSON.stringify({ prompt: aiOrderPrompt }),
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error || 'AI recommendation failed');
                        const rec = data.recommendation;
                        setAiRecommendation(rec);
                        setSelectedSupplierId(String(rec.supplierId));
                        setSelectedMedicineId(String(rec.medicineId));
                        setOrderQuantity(String(rec.quantity));
                      } catch (err) {
                        addToast({ title: 'AI Agent', description: err.message, variant: 'warning' });
                      } finally {
                        setAiLoading(false);
                      }
                    }}
                  >
                    {aiLoading ? 'Thinking...' : 'Ask AI Agent'}
                  </Button>
                </div>
                {aiRecommendation && (
                  <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-primary-text)' }}>
                    {aiRecommendation.reason}
                  </div>
                )}
              </div>

              {linkedSuppliers.length > 0 ? (
                <Select
                  label="Linked Supplier"
                  value={selectedSupplierId}
                  onChange={(e) => {
                    const nextSupId = e.target.value;
                    setSelectedSupplierId(nextSupId);
                    const nextSup = linkedSuppliers.find((s) => String(s.id) === nextSupId);
                    setSelectedMedicineId(
                      nextSup?.catalogue?.[0] ? String(nextSup.catalogue[0].medicineId) : ''
                    );
                  }}
                  options={linkedSuppliers.map((s) => ({
                    value: String(s.id),
                    label: `${s.uniqueId} — ${s.companyName} (${s.city})`,
                  }))}
                />
              ) : (
                <p style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                  No linked suppliers yet. Link a supplier ID below to place an order.
                </p>
              )}

              <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: '180px' }}>
                  <Input
                    label="Link Approved Supplier by ID"
                    placeholder="SUP-16-02"
                    value={linkSupplierCode}
                    onChange={(e) => setLinkSupplierCode(e.target.value.toUpperCase())}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      const res = await fetch(`${API_BASE_URL}/api/owner/suppliers/link`, {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                          Authorization: `Bearer ${token}`,
                        },
                        body: JSON.stringify({ supplierUniqueId: linkSupplierCode }),
                      });
                      const data = await res.json();
                      if (!res.ok) throw new Error(data.error || 'Could not link supplier');
                      addToast({ title: 'Supplier linked', description: data.message, variant: 'success' });
                      setLinkSupplierCode('SUP-');
                      loadReorderData();
                    } catch (err) {
                      addToast({ title: 'Link failed', description: err.message, variant: 'error' });
                    }
                  }}
                >
                  Link Supplier
                </Button>
              </div>
              {availableSuppliers.length > 0 && (
                <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                  Available IDs: {availableSuppliers.map((s) => `${s.uniqueId} (${s.companyName})`).join(', ')}
                </div>
              )}

              <Select
                label="Medicine (from linked supplier catalogue)"
                value={selectedMedicineId}
                onChange={(e) => setSelectedMedicineId(e.target.value)}
                options={
                  catalogue.length > 0
                    ? catalogue.map((c) => ({
                        value: String(c.medicineId),
                        label: `${c.medicineName} ${c.strength} — Rs. ${c.wholesalePrice.toFixed(2)} (${c.deliveryDays}d)`,
                      }))
                    : [{ value: '', label: 'No catalogue items for this supplier' }]
                }
              />

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', alignItems: 'end' }}>
                <Input
                  label="Quantity (strips)"
                  type="number"
                  min={activeItem?.minOrderQty || 1}
                  value={orderQuantity}
                  onChange={(e) => setOrderQuantity(e.target.value)}
                />
                <div style={{ fontSize: 'var(--mf-text-sm)', fontWeight: 600, paddingBottom: '8px' }}>
                  Est. Total: Rs. {estTotal}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>
      <Modal
        open={Boolean(deliveryOtpTarget)}
        onClose={() => setDeliveryOtpTarget(null)}
        title={`Verify Delivery OTP for ${deliveryOtpTarget?.pickup_code || ''}`}
        description="Ask the customer for their 6-digit Delivery OTP upon handing over the medicines."
      >
        {deliveryOtpTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
              Customer: <strong>{deliveryOtpTarget.customer_name}</strong> ({deliveryOtpTarget.delivery_phone || deliveryOtpTarget.customer_phone || 'N/A'}) • Payment: <strong>{String(deliveryOtpTarget.payment_method || 'cod').toUpperCase()}</strong>
            </div>
            <Input
              label="Customer Delivery OTP"
              placeholder="Enter 6-digit OTP"
              value={deliveryOtpInput}
              inputMode="numeric"
              maxLength={6}
              pattern="[0-9]{6}"
              onChange={(e) => setDeliveryOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              required
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="ghost" onClick={() => setDeliveryOtpTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={deliveryOtpInput.length !== 6}
                onClick={async () => {
                  try {
                    const res = await fetch(`${API_BASE_URL}/api/owner/reservations/${deliveryOtpTarget.id}/delivery`, {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify({
                        decision: 'delivered',
                        deliveryOtp: deliveryOtpInput,
                      }),
                    });
                    const data = await res.json();
                    if (!res.ok) throw new Error(data.error || 'OTP verification failed');
                    setDeliveryOtpTarget(null);
                    addToast({
                      title: 'Order Delivered ✓',
                      description: `${deliveryOtpTarget.pickup_code} verified with customer OTP.`,
                      variant: 'success',
                    });
                    loadReorderData();
                  } catch (err) {
                    addToast({ title: 'Invalid OTP', description: err.message, variant: 'error' });
                  }
                }}
              >
                Verify &amp; Mark Delivered
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(inspectOrderTarget)}
        onClose={() => setInspectOrderTarget(null)}
        title={`Inspect Order ${inspectOrderTarget?.pickup_code || ''}`}
        description="Verify each medicine, batch, and quantity before packing for delivery."
      >
        {inspectOrderTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)', lineHeight: 1.5 }}>
              <div>
                Customer: <strong>{inspectOrderTarget.customer_name}</strong>
                {inspectOrderTarget.customer_unique_id ? ` (${inspectOrderTarget.customer_unique_id})` : ''}
              </div>
              <div>
                Phone: <strong>{inspectOrderTarget.delivery_phone || inspectOrderTarget.customer_phone || 'N/A'}</strong> • Payment:{' '}
                <strong>
                  {String(inspectOrderTarget.payment_method || 'cod').toUpperCase().replace(/_/g, ' ')} ({inspectOrderTarget.payment_status || 'pending'})
                </strong>
              </div>
              {inspectOrderTarget.delivery_address && (
                <div>Address: {inspectOrderTarget.delivery_address}</div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {(inspectOrderTarget.itemsList || [
                {
                  id: inspectOrderTarget.id,
                  medicine_name: inspectOrderTarget.medicine_name,
                  strength: inspectOrderTarget.strength,
                  quantity: inspectOrderTarget.quantity,
                  batch_no: inspectOrderTarget.batch_no,
                  expiry_date: inspectOrderTarget.expiry_date,
                },
              ]).map((item, idx) => {
                const key = item.id || idx;
                const checked = Boolean(checkedMedIds[key]);
                return (
                  <label
                    key={key}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: '10px',
                      padding: '10px',
                      borderRadius: 'var(--mf-radius-md)',
                      border: '1px solid var(--mf-border)',
                      background: checked ? 'rgba(15, 118, 110, 0.08)' : 'var(--mf-surface)',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setCheckedMedIds((prev) => ({ ...prev, [key]: e.target.checked }))
                      }
                      style={{ marginTop: '3px', width: '16px', height: '16px' }}
                    />
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, fontSize: 'var(--mf-text-sm)' }}>
                        <span>
                          {idx + 1}. {item.medicine_name} {item.strength || ''}
                        </span>
                        <span>Qty: {item.quantity}</span>
                      </div>
                      <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)', marginTop: '2px' }}>
                        Batch: {item.batch_no || '-'}
                        {item.expiry_date
                          ? ` • Exp: ${new Date(item.expiry_date).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}`
                          : ''}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="primary" onClick={() => setInspectOrderTarget(null)}>
                Done
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </DashboardLayout>
  );
}
