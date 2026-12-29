import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from '../utils/api';
import {
  AlertTriangle,
  BarChart3,
  Download,
  FileText,
  LayoutDashboard,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { DashboardLayout } from '../components/layout/DashboardLayout';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Modal,
  Select,
  Tabs,
} from '../components/ui';
import { PharmacyMap } from '../components/ui/PharmacyMap';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiFetch as fetch } from '../utils/api';


const ADMIN_NAV = [
  { label: 'Overview', to: '/admin', icon: LayoutDashboard },
  { label: 'Verification Queue', to: '/admin#verify', icon: ShieldCheck },
  { label: 'Analytics', to: '/admin#analytics', icon: BarChart3 },
];

const EXIF_FLAG_LABELS = {
  green: { variant: 'verified', label: 'Green (< 100 m)' },
  amber: { variant: 'pending', label: 'No EXIF (Unable to verify location)' },
  red: { variant: 'rejected', label: 'Red (> 100 m)' },
};

export function AdminDashboardPage() {
  const { token, user } = useAuth();
  const { addToast } = useToast();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('pending');
  const [queue, setQueue] = useState([]);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [suspendTarget, setSuspendTarget] = useState(null);
  const [suspendDuration, setSuspendDuration] = useState('30');
  const [suspendCustomDate, setSuspendCustomDate] = useState('');
  const [suspendReason, setSuspendReason] = useState('');
  const [previewImage, setPreviewImage] = useState(null);
  const [submittingDecision, setSubmittingDecision] = useState(false);
  const [forecastReport, setForecastReport] = useState(null);
  const [areaShortages, setAreaShortages] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [supplierQueue, setSupplierQueue] = useState([]);
  const [supplierRejectTarget, setSupplierRejectTarget] = useState(null);
  const [supplierRejectReason, setSupplierRejectReason] = useState('');
  const [complaints, setComplaints] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [reportPopupOpen, setReportPopupOpen] = useState(false);
  const seenOpenComplaintIdsRef = useRef(new Set());
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditFilters, setAuditFilters] = useState({ adminId: '', action: '', from: '', to: '' });

  const loadAuditLogs = useCallback(async () => {
    if (!token) return;
    const qs = new URLSearchParams();
    if (auditFilters.adminId) qs.set('adminId', auditFilters.adminId);
    if (auditFilters.action) qs.set('action', auditFilters.action);
    if (auditFilters.from) qs.set('from', auditFilters.from);
    if (auditFilters.to) qs.set('to', auditFilters.to);

    const res = await fetch(`${API_BASE_URL}/api/admin/audit-log?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const d = await res.json();
      setAuditLogs(d.logs || []);
    }
  }, [token, auditFilters]);

  const loadQueue = useCallback(async () => {
    if (!token) return;
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [qRes, fcRes, shRes, anRes, supRes, compRes, notifRes] = await Promise.all([
        fetch(
          `${API_BASE_URL}/api/admin/verification-queue?status=${encodeURIComponent(statusFilter)}`,
          { headers }
        ),
        fetch(`${API_BASE_URL}/api/admin/forecast-comparison`, { headers }),
        fetch(`${API_BASE_URL}/api/admin/area-shortages`, { headers }),
        fetch(`${API_BASE_URL}/api/admin/analytics`, { headers }),
        fetch(`${API_BASE_URL}/api/admin/suppliers/queue?status=pending`, { headers }),
        fetch(`${API_BASE_URL}/api/admin/complaints?status=all`, { headers }),
        fetch(`${API_BASE_URL}/api/notifications`, { headers, credentials: 'include' }),
      ]);
      if (qRes.ok) {
        const data = await qRes.json();
        setQueue(data.pharmacies || []);
      }
      if (fcRes.ok) setForecastReport(await fcRes.json());
      if (shRes.ok) {
        const sh = await shRes.json();
        setAreaShortages(sh.shortages || []);
      }
      if (anRes.ok) setAnalytics(await anRes.json());
      if (supRes.ok) {
        const sd = await supRes.json();
        setSupplierQueue(sd.suppliers || []);
      }
      if (compRes.ok) {
        const cd = await compRes.json();
        const nextComplaints = cd.complaints || [];
        setComplaints(nextComplaints);
        const openOnes = nextComplaints.filter((c) => c.status === 'open');
        const unseenOpen = openOnes.filter((c) => !seenOpenComplaintIdsRef.current.has(c.id));
        if (unseenOpen.length > 0) {
          unseenOpen.forEach((c) => seenOpenComplaintIdsRef.current.add(c.id));
          setReportPopupOpen(true);
          addToast({
            title: `${unseenOpen.length} Open Customer Report${unseenOpen.length > 1 ? 's' : ''}`,
            description: `${unseenOpen[0].pharmacy_name}: ${unseenOpen[0].reason}`,
            variant: 'warning',
          });
        }
      }
      if (notifRes.ok) {
        const nd = await notifRes.json();
        setNotifications(
          (nd.notifications || []).map((n) => ({
            id: n.id,
            title: `${n.title}${n.message ? ` — ${n.message}` : ''}`,
            time: new Date(n.created_at).toLocaleTimeString(),
            read: n.is_read,
          }))
        );
      }
      loadAuditLogs();
    } catch {
      // Ignore offline/test fetch errors
    }
  }, [token, statusFilter, loadAuditLogs]);

  const downloadCsv = async (type) => {
    if (!token) return;
    const res = await fetch(`${API_BASE_URL}/api/admin/reports/export?type=${type}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medifind-${type}-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    loadQueue();
    if (!token) return undefined;
    const timer = setInterval(loadQueue, 15000);
    return () => clearInterval(timer);
  }, [loadQueue, token]);

  const handleDecision = async (pharmacy, decision, reason = '', extra = {}) => {
    setSubmittingDecision(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/admin/pharmacies/${pharmacy.id}/decision`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ decision, reason, ...extra }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not record decision');
      }
      addToast({
        title: `${pharmacy.name} ${decision}`,
        description:
          decision === 'verified'
            ? 'Pharmacy is now live in customer search.'
            : decision === 'suspended'
              ? `Pharmacy & owner login suspended.${reason ? ` Reason: ${reason}` : ''}`
              : `Rejection recorded: ${reason}`,
        variant: decision === 'verified' ? 'success' : 'warning',
      });
      setRejectTarget(null);
      setRejectReason('');
      loadQueue();
    } catch (err) {
      addToast({
        title: 'Action failed',
        description: err.message,
        variant: 'error',
      });
    } finally {
      setSubmittingDecision(false);
    }
  };

  const filteredQueue = queue.filter(
    (item) =>
      !search ||
      item.name?.toLowerCase().includes(search.toLowerCase()) ||
      item.drug_licence_no?.toLowerCase().includes(search.toLowerCase()) ||
      item.gstin?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <DashboardLayout
      roleLabel="Admin"
      userName={user?.fullName || 'Admin'}
      navItems={ADMIN_NAV}
      searchValue={search}
      onSearchChange={setSearch}
      notifications={notifications}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h1 style={{ fontSize: 'var(--mf-text-2xl)' }}>Admin Dashboard</h1>
            <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
              Analytics, verification queues, complaint governance, audit log, and CSV exports.
            </p>
          </div>
          {token && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <Button size="sm" variant="secondary" leftIcon={<Download size={14} />} onClick={() => downloadCsv('analytics')}>
                Export Analytics CSV
              </Button>
              <Button size="sm" variant="secondary" leftIcon={<Download size={14} />} onClick={() => downloadCsv('complaints')}>
                Export Complaints CSV
              </Button>
              <Button size="sm" variant="secondary" leftIcon={<Download size={14} />} onClick={() => downloadCsv('audit')}>
                Export Audit CSV
              </Button>
            </div>
          )}
        </div>

        {analytics && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '14px' }}>
            <Card compact>
              <CardDescription>Pharmacies by Status</CardDescription>
              <div style={{ fontSize: 'var(--mf-text-xs)', marginTop: '6px' }}>
                Verified: {analytics.tiles.pharmaciesByStatus.verified} • Pending: {analytics.tiles.pharmaciesByStatus.pending} • Rejected: {analytics.tiles.pharmaciesByStatus.rejected} • Suspended: {analytics.tiles.pharmaciesByStatus.suspended}
              </div>
            </Card>
            <Card compact>
              <CardDescription>Suppliers by Status</CardDescription>
              <div style={{ fontSize: 'var(--mf-text-xs)', marginTop: '6px' }}>
                Approved: {analytics.tiles.suppliersByStatus.approved} • Pending: {analytics.tiles.suppliersByStatus.pending} • Rejected: {analytics.tiles.suppliersByStatus.rejected}
              </div>
            </Card>
            <Card compact>
              <CardDescription>Total Users</CardDescription>
              <div style={{ fontSize: 'var(--mf-text-2xl)', fontWeight: 700, marginTop: '4px' }}>
                {analytics.tiles.totalUsers}
              </div>
            </Card>
            <Card compact>
              <CardDescription>Open Complaints</CardDescription>
              <div style={{ fontSize: 'var(--mf-text-2xl)', fontWeight: 700, marginTop: '4px' }}>
                {analytics.tiles.openComplaints}
              </div>
            </Card>
            <Card compact>
              <CardDescription>Orders in Progress</CardDescription>
              <div style={{ fontSize: 'var(--mf-text-2xl)', fontWeight: 700, marginTop: '4px' }}>
                {analytics.tiles.ordersInProgress}
              </div>
            </Card>
            <Card compact>
              <CardDescription>Avg Pharmacy Response</CardDescription>
              <div style={{ fontSize: 'var(--mf-text-xl)', fontWeight: 700, marginTop: '4px' }}>
                {analytics.avgReservationResponseMinutes} min
              </div>
            </Card>
          </div>
        )}

        <div
          role="note"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: '10px',
            padding: '12px 16px',
            borderRadius: 'var(--mf-radius-md)',
            backgroundColor: 'var(--mf-warning-bg)',
            color: 'var(--mf-warning-text)',
            fontSize: 'var(--mf-text-sm)',
          }}
        >
          <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
          <div>
            <strong>EXIF Data Disclaimer:</strong> EXIF GPS metadata can be faked or stripped. Treat the EXIF distance flag as a supporting check only—you make the final verification decision.
          </div>
        </div>

        <Card id="verify">
          <CardHeader>
            <div>
              <CardTitle>Verification Queue</CardTitle>
              <CardDescription>
                Pending pharmacies are hidden from customer search, reservations, and AI assistant until verified.
              </CardDescription>
            </div>
            <Tabs
              value={statusFilter}
              onChange={setStatusFilter}
              tabs={[
                { id: 'pending', label: 'Pending' },
                { id: 'verified', label: 'Verified' },
                { id: 'rejected', label: 'Rejected' },
                { id: 'all', label: 'All' },
              ]}
            />
          </CardHeader>
          <CardContent>
            {filteredQueue.length === 0 ? (
              <EmptyState
                icon={<ShieldCheck size={22} />}
                title={`No ${statusFilter === 'all' ? '' : statusFilter + ' '}pharmacies in queue`}
                description="Submitted pharmacies awaiting verification will appear side by side here."
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                {filteredQueue.map((item) => {
                  const flagInfo = EXIF_FLAG_LABELS[item.exif_flag] || EXIF_FLAG_LABELS.amber;
                  const shopPhotoUrl = item.shop_photo_path
                    ? `${API_BASE_URL}${item.shop_photo_path}`
                    : null;
                  const licenceDocUrl = item.licence_doc_path
                    ? `${API_BASE_URL}${item.licence_doc_path}`
                    : null;
                  const isPdf = item.licence_doc_path?.toLowerCase().endsWith('.pdf');

                  return (
                    <Card key={item.id} compact>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: '12px',
                          marginBottom: '16px',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 'var(--mf-text-lg)' }}>
                            {item.name}
                          </div>
                          <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                            Owner: {item.owner_name} ({item.owner_email}) • {item.city}
                          </div>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                          <Badge variant={item.status}>{item.status}</Badge>
                          <Badge variant={flagInfo.variant} showIcon={false}>
                            {flagInfo.label}
                          </Badge>
                          {item.photo_source === 'gallery_upload' && (
                            <Badge variant="pending" showIcon={false}>
                              gallery upload
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                          gap: '16px',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 'var(--mf-text-sm)', marginBottom: '6px' }}>
                            Shop Photo ({item.photo_source === 'gallery_upload' ? 'Gallery upload' : 'Camera capture'})
                          </div>
                          {shopPhotoUrl ? (
                            <button
                              type="button"
                              onClick={() => setPreviewImage({ url: shopPhotoUrl, title: `${item.name} — Shop Photo` })}
                              style={{
                                display: 'block',
                                width: '100%',
                                padding: 0,
                                border: 'none',
                                background: 'transparent',
                                cursor: 'zoom-in',
                                textAlign: 'left',
                              }}
                              title="Click to inspect full photo"
                            >
                              <img
                                src={shopPhotoUrl}
                                alt={`${item.name} shop`}
                                style={{
                                  width: '100%',
                                  height: '160px',
                                  objectFit: 'cover',
                                  borderRadius: 'var(--mf-radius-md)',
                                  border: '1px solid var(--mf-border)',
                                }}
                              />
                              <span style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-primary-text)', display: 'inline-block', marginTop: '4px' }}>
                                Click photo to inspect full size
                              </span>
                            </button>
                          ) : (
                            <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                              No shop photo uploaded
                            </div>
                          )}
                        </div>

                        <div>
                          <div style={{ fontWeight: 600, fontSize: 'var(--mf-text-sm)', marginBottom: '6px' }}>
                            Licence Document
                          </div>
                          {licenceDocUrl ? (
                            isPdf ? (
                              <a
                                href={licenceDocUrl}
                                target="_blank"
                                rel="noreferrer"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  padding: '12px',
                                  borderRadius: 'var(--mf-radius-md)',
                                  border: '1px solid var(--mf-border)',
                                }}
                              >
                                <FileText size={18} />
                                <span>Open Licence PDF</span>
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPreviewImage({ url: licenceDocUrl, title: `${item.name} — Licence Document` })}
                                style={{
                                  display: 'block',
                                  width: '100%',
                                  padding: 0,
                                  border: 'none',
                                  background: 'transparent',
                                  cursor: 'zoom-in',
                                  textAlign: 'left',
                                }}
                                title="Click to inspect full document"
                              >
                                <img
                                  src={licenceDocUrl}
                                  alt={`${item.name} licence`}
                                  style={{
                                    width: '100%',
                                    height: '160px',
                                    objectFit: 'cover',
                                    borderRadius: 'var(--mf-radius-md)',
                                    border: '1px solid var(--mf-border)',
                                  }}
                                />
                                <span style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-primary-text)', display: 'inline-block', marginTop: '4px' }}>
                                  Click document to inspect full size
                                </span>
                              </button>
                            )
                          ) : (
                            <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                              No licence document uploaded
                            </div>
                          )}
                        </div>

                        <div
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px',
                            fontSize: 'var(--mf-text-sm)',
                          }}
                        >
                          <div>
                            <strong>Licence No:</strong> {item.drug_licence_no}
                          </div>
                          <div>
                            <strong>GSTIN:</strong> {item.gstin || 'N/A'}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <MapPin size={15} />
                            <span>
                              <strong>Submitted Pin:</strong>{' '}
                              {item.latitude != null ? `${item.latitude}, ${item.longitude}` : 'N/A'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <MapPin size={15} />
                            <span>
                              <strong>EXIF Pin:</strong>{' '}
                              {item.has_exif
                                ? `${item.exif_lat}, ${item.exif_lng}`
                                : 'No EXIF (Unable to verify location)'}
                            </span>
                          </div>
                          <div>
                            <strong>Photo-to-GPS Distance:</strong>{' '}
                            {item.photo_gps_distance_m != null
                              ? `${item.photo_gps_distance_m} m`
                              : 'No EXIF (Unable to verify location)'}
                          </div>
                        </div>
                      </div>

                      {item.status === 'pending' && (
                        <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
                          <Button
                            variant="primary"
                            size="sm"
                            disabled={submittingDecision}
                            onClick={() => handleDecision(item, 'verified')}
                          >
                            Approve Pharmacy
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={submittingDecision}
                            onClick={() => {
                              setRejectTarget(item);
                              setRejectReason('');
                            }}
                          >
                            Reject with Reason
                          </Button>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card id="analytics">
          <CardHeader>
            <div>
              <CardTitle>Forecasting Model Comparison</CardTitle>
              <CardDescription>
                {forecastReport?.dataLabel || 'Least-Squares Trend vs. ARIMA vs. Gradient Boosting (60-day synthetic sales dataset)'}
              </CardDescription>
            </div>
            <Badge variant="pending" showIcon={false}>Synthetic Data</Badge>
          </CardHeader>
          <CardContent>
            {forecastReport?.models?.length ? (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                {forecastReport.models.map((m) => (
                  <Card key={m.modelName} compact>
                    <div style={{ fontWeight: 700 }}>{m.modelName}</div>
                    <div style={{ fontSize: 'var(--mf-text-xs)', marginTop: '4px' }}>
                      <strong>WAPE:</strong> {m.wape}% • <strong>RMSE:</strong> {m.rmse}
                    </div>
                  </Card>
                ))}
              </div>
            ) : (
              <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                Sign in as admin to view model evaluation metrics.
              </p>
            )}
          </CardContent>
        </Card>

        <Card id="shortages">
          <CardHeader>
            <div>
              <CardTitle>Area Shortage Prediction (Next 7 Days)</CardTitle>
              <CardDescription>
                Aggregated area stock vs. 7-day predicted demand across verified pharmacies.
              </CardDescription>
            </div>
            <Badge variant="rejected" showIcon={false}>{areaShortages.length} flagged</Badge>
          </CardHeader>
          <CardContent>
            {areaShortages.length === 0 ? (
              <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                No area shortages flagged right now.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {areaShortages.slice(0, 10).map((s, idx) => (
                  <div
                    key={`${s.area}-${s.medicineId}-${idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 10px',
                      border: '1px solid var(--mf-border)',
                      borderRadius: 'var(--mf-radius-sm)',
                      fontSize: 'var(--mf-text-xs)',
                    }}
                  >
                    <span>
                      <strong>{s.area}</strong> — {s.medicineName} ({s.strength})
                    </span>
                    <span>
                      Stock: {s.totalAreaStock} / 7d Demand: {s.predicted7dDemand}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {analytics && (
          <Card id="heatmap">
            <CardHeader>
              <div>
                <CardTitle>Demand Heatmap & Search Misses</CardTitle>
                <CardDescription>
                  Most searched medicines by area, search misses (zero stock), and interactive demand map.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <PharmacyMap
                  customerCoords={{ latitude: 13.0498, longitude: 80.2565 }}
                  pharmacies={(analytics.heatmapPoints || []).map((pt, idx) => ({
                    pharmacyId: `hm-${idx}`,
                    pharmacyName: `${pt.area} (${pt.search_count} searches, ${pt.miss_count} misses)`,
                    latitude: pt.latitude,
                    longitude: pt.longitude,
                    roadDistanceKm: pt.search_count,
                    travelTimeMinutes: pt.miss_count,
                  }))}
                />
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
                  <div>
                    <strong style={{ fontSize: 'var(--mf-text-sm)' }}>Top Searched Medicines</strong>
                    {(analytics.topSearchedMedicines || []).map((m, i) => (
                      <div key={i} style={{ fontSize: 'var(--mf-text-xs)', marginTop: '4px' }}>
                        {m.medicine}: {m.search_count} searches ({m.miss_count} misses)
                      </div>
                    ))}
                  </div>
                  <div>
                    <strong style={{ fontSize: 'var(--mf-text-sm)' }}>Search Misses (No Stock Anywhere)</strong>
                    {(analytics.searchMisses || []).map((m, i) => (
                      <div key={i} style={{ fontSize: 'var(--mf-text-xs)', marginTop: '4px' }}>
                        {m.medicine} ({m.area}): {m.miss_count} miss(es)
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <Card id="supplier-queue">
          <CardHeader>
            <div>
              <CardTitle>Supplier Verification Queue</CardTitle>
              <CardDescription>Approve or reject pending suppliers with a mandatory reason.</CardDescription>
            </div>
            <Badge variant="pending" showIcon={false}>{supplierQueue.length} pending</Badge>
          </CardHeader>
          <CardContent>
            {supplierQueue.length === 0 ? (
              <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                No pending suppliers in queue.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {supplierQueue.map((sup) => (
                  <div
                    key={sup.id}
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
                      <div style={{ fontWeight: 700 }}>{sup.company_name}</div>
                      <div>Licence: {sup.drug_licence_no} • GSTIN: {sup.gstin || 'N/A'} • {sup.city}</div>
                    </div>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={async () => {
                          await fetch(`${API_BASE_URL}/api/admin/suppliers/${sup.id}/decision`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                            body: JSON.stringify({ decision: 'approved' }),
                          });
                          loadQueue();
                        }}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setSupplierRejectTarget(sup);
                          setSupplierRejectReason('');
                        }}
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card id="complaints">
          <CardHeader>
            <div>
              <CardTitle>Complaint Management</CardTitle>
              <CardDescription>View, resolve complaints, and suspend or reinstate pharmacies.</CardDescription>
            </div>
            <Badge variant="pending" showIcon={false}>{complaints.length}</Badge>
          </CardHeader>
          <CardContent>
            {complaints.length === 0 ? (
              <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                No complaints recorded.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {complaints.map((c) => (
                  <div
                    key={c.id}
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
                      <div style={{ fontWeight: 700 }}>{c.pharmacy_name} ({c.pharmacy_status}) — {c.reason}</div>
                      <div style={{ color: 'var(--mf-text-muted)' }}>By {c.customer_name} • Complaint status: {c.status}</div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {c.status === 'open' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            await fetch(`${API_BASE_URL}/api/admin/complaints/${c.id}/resolve`, {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                              body: JSON.stringify({ status: 'resolved' }),
                            });
                            loadQueue();
                          }}
                        >
                          Resolve
                        </Button>
                      )}
                      {c.pharmacy_status === 'suspended' ? (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => handleDecision({ id: c.pharmacy_id, name: c.pharmacy_name }, 'verified')}
                        >
                          Reinstate Pharmacy
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setSuspendTarget({ id: c.pharmacy_id, name: c.pharmacy_name });
                            setSuspendDuration('30');
                            setSuspendCustomDate('');
                            setSuspendReason(c.reason || '');
                          }}
                        >
                          Suspend Pharmacy
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card id="audit-log">
          <CardHeader>
            <div>
              <CardTitle>Audit Log Viewer</CardTitle>
              <CardDescription>Filter governance decisions by admin ID, action, and date range.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px', marginBottom: '12px' }}>
              <Input
                label="Admin ID"
                value={auditFilters.adminId}
                onChange={(e) => setAuditFilters({ ...auditFilters, adminId: e.target.value })}
                placeholder="1"
              />
              <Input
                label="Action"
                value={auditFilters.action}
                onChange={(e) => setAuditFilters({ ...auditFilters, action: e.target.value })}
                placeholder="PHARMACY_"
              />
              <Input
                label="From"
                type="date"
                value={auditFilters.from}
                onChange={(e) => setAuditFilters({ ...auditFilters, from: e.target.value })}
              />
              <Input
                label="To"
                type="date"
                value={auditFilters.to}
                onChange={(e) => setAuditFilters({ ...auditFilters, to: e.target.value })}
              />
              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <Button size="sm" variant="secondary" onClick={loadAuditLogs}>Apply</Button>
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '220px', overflowY: 'auto' }}>
              {auditLogs.map((log) => (
                <div key={log.id} style={{ fontSize: 'var(--mf-text-xs)', padding: '6px 8px', borderBottom: '1px solid var(--mf-border)' }}>
                  <strong>{log.action}</strong> • Target: {log.target || log.entity_type} • Admin: {log.admin_email || log.admin_id || 'System'} • {new Date(log.timestamp).toLocaleString()}
                  {log.reason ? ` • Reason: ${log.reason}` : ''}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <Modal
        open={Boolean(supplierRejectTarget)}
        onClose={() => setSupplierRejectTarget(null)}
        title={`Reject ${supplierRejectTarget?.company_name || 'Supplier'}`}
        description="A rejection reason is mandatory."
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <Input
            label="Mandatory Rejection Reason"
            value={supplierRejectReason}
            onChange={(e) => setSupplierRejectReason(e.target.value)}
          />
          <Button
            variant="primary"
            disabled={!supplierRejectReason.trim()}
            onClick={async () => {
              await fetch(`${API_BASE_URL}/api/admin/suppliers/${supplierRejectTarget.id}/decision`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify({ decision: 'rejected', reason: supplierRejectReason.trim() }),
              });
              setSupplierRejectTarget(null);
              loadQueue();
            }}
          >
            Confirm Supplier Rejection
          </Button>
        </div>
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={`Reject ${rejectTarget?.name || 'Pharmacy'}`}
        description="A rejection reason is mandatory and will be shown to the pharmacy owner."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!rejectReason.trim() || submittingDecision}
              onClick={() => handleDecision(rejectTarget, 'rejected', rejectReason.trim())}
            >
              Confirm Rejection
            </Button>
          </>
        }
      >
        <Input
          label="Mandatory Rejection Reason"
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          placeholder="e.g., Shop photo GPS is 4.2 km away from submitted address; please retake at shop."
          required
        />
      </Modal>

      <Modal
        size="lg"
        open={Boolean(previewImage)}
        onClose={() => setPreviewImage(null)}
        title={previewImage?.title || 'Document Preview'}
        footer={
          <>
            {previewImage?.url && (
              <a
                href={previewImage.url}
                target="_blank"
                rel="noreferrer"
                className="mf-btn mf-btn--secondary"
                style={{ textDecoration: 'none' }}
              >
                Open in New Tab
              </a>
            )}
            <Button variant="primary" onClick={() => setPreviewImage(null)}>
              Close
            </Button>
          </>
        }
      >
        {previewImage?.url && (
          <div style={{ display: 'flex', justifyContent: 'center', background: 'var(--mf-bg)', borderRadius: 'var(--mf-radius-md)', padding: '8px' }}>
            <img
              src={previewImage.url}
              alt={previewImage.title}
              style={{
                maxWidth: '100%',
                maxHeight: '72vh',
                objectFit: 'contain',
                borderRadius: 'var(--mf-radius-sm)',
              }}
            />
          </div>
        )}
      </Modal>
      <Modal
        open={reportPopupOpen}
        onClose={() => setReportPopupOpen(false)}
        title="New Customer Reports"
        description="Customers have submitted complaints against pharmacies. Review and take action."
        footer={
          <>
            <Button variant="ghost" onClick={() => setReportPopupOpen(false)}>
              Dismiss
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setReportPopupOpen(false);
                document.getElementById('complaints')?.scrollIntoView({ behavior: 'smooth' });
              }}
            >
              Go to Complaint Management
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '300px', overflowY: 'auto' }}>
          {complaints
            .filter((c) => c.status === 'open')
            .map((c) => (
              <div
                key={c.id}
                style={{
                  padding: '10px',
                  borderRadius: 'var(--mf-radius-md)',
                  border: '1px solid var(--mf-border)',
                  fontSize: 'var(--mf-text-xs)',
                }}
              >
                <div style={{ fontWeight: 600 }}>
                  {c.pharmacy_name} — {c.reason}
                </div>
                <div style={{ color: 'var(--mf-text-muted)', marginTop: '2px' }}>
                  Customer: {c.customer_name} {c.details ? `• ${c.details}` : ''}
                </div>
              </div>
            ))}
        </div>
      </Modal>
      <Modal
        open={Boolean(suspendTarget)}
        onClose={() => setSuspendTarget(null)}
        title={`Suspend ${suspendTarget?.name || 'Pharmacy'}`}
        description="Choose how long the pharmacy and owner login should remain suspended. Login automatically resumes after the selected date."
        footer={
          <>
            <Button variant="ghost" onClick={() => setSuspendTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={submittingDecision || (suspendDuration === 'custom' && !suspendCustomDate)}
              onClick={async () => {
                if (!suspendTarget) return;
                const extra =
                  suspendDuration === 'custom'
                    ? { suspendedUntil: new Date(`${suspendCustomDate}T23:59:59`).toISOString() }
                    : { suspendDays: Number(suspendDuration) };
                await handleDecision(suspendTarget, 'suspended', suspendReason, extra);
                setSuspendTarget(null);
              }}
            >
              {submittingDecision ? 'Suspending...' : 'Confirm Suspension'}
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <Select
            label="Suspension Duration"
            value={suspendDuration}
            onChange={(e) => setSuspendDuration(e.target.value)}
            options={[
              { value: '30', label: '30 Days (1 Month)' },
              { value: '60', label: '60 Days (2 Months)' },
              { value: 'custom', label: 'Custom Unlock Date' },
            ]}
          />
          {suspendDuration === 'custom' && (
            <Input
              label="Allow Login After Date"
              type="date"
              min={new Date(Date.now() + 86400000).toISOString().slice(0, 10)}
              value={suspendCustomDate}
              onChange={(e) => setSuspendCustomDate(e.target.value)}
              required
            />
          )}
          <Input
            label="Suspension Reason"
            placeholder="e.g. Multiple customer complaints or compliance review"
            value={suspendReason}
            onChange={(e) => setSuspendReason(e.target.value)}
          />
        </div>
      </Modal>
    </DashboardLayout>
  );
}
