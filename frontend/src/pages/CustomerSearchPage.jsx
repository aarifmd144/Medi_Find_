import { useCallback, useEffect, useRef, useState } from 'react';
import { API_BASE_URL, apiFetch } from '../utils/api';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Bot,
  CalendarClock,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Languages,
  MapPin,
  Mic,
  Navigation,
  Pill,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from 'lucide-react';
import { CustomerLayout } from '../components/layout/CustomerLayout';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Chip,
  Drawer,
  EmptyState,
  FileUpload,
  Input,
  MapCard,
  Modal,
  Select,
} from '../components/ui';
import { buildDirectionsUrl, PharmacyMap } from '../components/ui/PharmacyMap';
import { CustomerProfileSection } from '../components/customer/CustomerProfileSection';
import { RazorpayCheckoutModal } from '../components/customer/RazorpayCheckoutModal';
import { ReceiptModal } from '../components/customer/ReceiptModal';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiFetch as fetch } from '../utils/api';


const SAMPLE_PHARMACIES = [
  {
    id: 'ph-1',
    pharmacyId: 1,
    medicineId: 1,
    pharmacyName: 'Apollo Care Pharmacy',
    address: '42 Cathedral Road, Gopalapuram, Chennai',
    distanceKm: 1.4,
    etaMinutes: 6,
    coordinates: '13.0498° N, 80.2565° E',
    medicine: 'Paracetamol 500mg (Dolo)',
    stock: 42,
    price: 'Rs. 32.00',
    verified: true,
    openNow: true,
  },
  {
    id: 'ph-2',
    pharmacyId: 2,
    medicineId: 1,
    pharmacyName: 'MedPlus Health Hub',
    address: '18 Anna Salai, Teynampet, Chennai',
    distanceKm: 2.8,
    etaMinutes: 11,
    coordinates: '13.0412° N, 80.2491° E',
    medicine: 'Paracetamol 500mg (Generic)',
    stock: 7,
    price: 'Rs. 18.50',
    verified: true,
    openNow: true,
  },
];

const UI_LABELS = {
  en: {
    heading: 'Find medicines nearby',
    subtitle: 'Search by medicine name or find pharmacies near you.',
    addLabel: 'Add medicine',
    placeholder: 'Search medicine (e.g. Paracetamol)',
    addBtn: 'Add',
    searchBtn: 'Search',
    locationSearchBtn: 'Nearby Pharmacies',
    voiceBtn: 'Voice',
    scanBtn: 'Scan Rx',
  },
  ta: {
    heading: 'அருகிலுள்ள மருந்துகளைத் தேடுங்கள்',
    subtitle: 'மருந்து பெயர் அல்லது அருகிலுள்ள மருந்தகங்களைத் தேடுங்கள்.',
    addLabel: 'மருந்து சேர்க்கவும்',
    placeholder: 'மருந்து தேடுங்கள் (எ.கா. Paracetamol)',
    addBtn: 'சேர்',
    searchBtn: 'தேடு',
    locationSearchBtn: 'அருகிலுள்ள மருந்தகங்கள்',
    voiceBtn: 'குரல் தேடல்',
    scanBtn: 'மருந்துச்சீட்டு',
  },
};

export function CustomerSearchPage() {
  const { token, user } = useAuth();
  const { addToast } = useToast();
  const [lang, setLang] = useState('en');
  const t = UI_LABELS[lang] || UI_LABELS.en;
  const [activeTab, setActiveTab] = useState('search');
  const [assistantQuery, setAssistantQuery] = useState('');
  const [assistantMessages, setAssistantMessages] = useState([]);
  const [assistantLoading, setAssistantLoading] = useState(false);
  const assistantEndRef = useRef(null);
  const [medicineInput, setMedicineInput] = useState('');
  const [quantityInput, setQuantityInput] = useState(1);
  const [medicineList, setMedicineList] = useState([]);
  const [sortBy, setSortBy] = useState('nearest');
  const [coords, setCoords] = useState(() => {
    try {
      const saved = localStorage.getItem('mf_last_coords');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Number.isFinite(parsed?.latitude) && Number.isFinite(parsed?.longitude)) {
          return { latitude: parsed.latitude, longitude: parsed.longitude };
        }
      }
    } catch {
      // ignore storage errors
    }
    return { latitude: 13.0498, longitude: 80.2565 };
  });
  const [gpsStatus, setGpsStatus] = useState('default');
  const [multiResult, setMultiResult] = useState(null);
  const [nearbyPharmacies, setNearbyPharmacies] = useState(null);
  const [searching, setSearching] = useState(false);

  const [selectedFilters, setSelectedFilters] = useState(['Verified']);
  const [maxDistanceKm, setMaxDistanceKm] = useState('all');
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanningRx, setScanningRx] = useState(false);
  const [rxItems, setRxItems] = useState([]);
  const [rxMeta, setRxMeta] = useState(null);
  const [activePrescriptionId, setActivePrescriptionId] = useState(null);

  const [reservations, setReservations] = useState([]);
  const [reservationFilter, setReservationFilter] = useState('active');
  const [reservationSearch, setReservationSearch] = useState('');
  const [reservationMonthFilter, setReservationMonthFilter] = useState('all');
  const [reservationPage, setReservationPage] = useState(1);
  const [expandedReservationKeys, setExpandedReservationKeys] = useState({});
  const [reminders, setReminders] = useState([]);
  const [reminderDrawerOpen, setReminderDrawerOpen] = useState(false);
  const [editingReminderId, setEditingReminderId] = useState(null);
  const [editingReminderTime, setEditingReminderTime] = useState('09:00');
  const [reminderForm, setReminderForm] = useState({
    medicineName: '',
    dosage: '1 tablet after food',
    reminderTime: '09:00',
    reminderTimes: [],
    totalDays: '7',
    notifyEmail: true,
  });
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewForm, setReviewForm] = useState({ rating: 5, comment: '' });
  const [reportTarget, setReportTarget] = useState(null);
  const [reportReason, setReportReason] = useState('');
  const [escalationLogs, setEscalationLogs] = useState([]);
  const [lastWaLinks, setLastWaLinks] = useState([]);
  const [checkoutTarget, setCheckoutTarget] = useState(null);
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);
  const [razorpayOpen, setRazorpayOpen] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptData, setReceiptData] = useState(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [addressLoading, setAddressLoading] = useState(false);
  const [checkoutForm, setCheckoutForm] = useState({
    mode: 'pickup',
    deliveryPhone: '+91 ',
    deliveryAddress: '',
    deliveryPincode: '',
    deliveryPreferredTime: 'Anytime',
    paymentMethod: 'cod',
    upiId: '',
    cardLast4: '',
    bankName: 'SBI',
    useGps: true,
  });

  const loadCustomerData = useCallback(async () => {
    if (!token) return;
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [resRes, remRes] = await Promise.all([
        apiFetch(`${API_BASE_URL}/api/customer/reservations`, { headers }),
        apiFetch(`${API_BASE_URL}/api/customer/reminders`, { headers }),
      ]);
      if (resRes.ok) {
        const d = await resRes.json();
        setReservations(d.reservations || []);
      }
      if (remRes.ok) {
        const d = await remRes.json();
        setReminders(d.reminders || []);
      }
    } catch {
      // Ignore offline/test fetch errors
    }
  }, [token]);

  useEffect(() => {
    if (token) {
      loadCustomerData();
    }
  }, [token, activeTab, loadCustomerData]);

  const fillAddressFromGps = useCallback(async (lat, lng) => {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    setAddressLoading(true);
    try {
      const res = await globalThis.fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`,
        { headers: { Accept: 'application/json' } }
      );
      if (res.ok) {
        const data = await res.json();
        const addr = data?.address || {};
        const lineParts = [
          addr.house_number,
          addr.road || addr.pedestrian || addr.neighbourhood,
          addr.suburb || addr.city_district,
          addr.city || addr.town || addr.village || addr.state_district,
          addr.state,
        ].filter(Boolean);
        const formatted = lineParts.length > 0 ? lineParts.join(', ') : data?.display_name || '';
        setCheckoutForm((prev) => ({
          ...prev,
          deliveryAddress: formatted || `GPS Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
          deliveryPincode: addr.postcode || prev.deliveryPincode || '',
        }));
      }
    } catch {
      setCheckoutForm((prev) => ({
        ...prev,
        deliveryAddress: prev.deliveryAddress || `GPS Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`,
      }));
    } finally {
      setAddressLoading(false);
    }
  }, []);

  const reserveItemsAtPharmacy = useCallback(
    (pharmacyId, pharmacyName, items = [], initialMode = 'pickup', totalAmount = 0) => {
      if (!token) {
        addToast({
          title: 'Sign in required',
          description: 'Please sign in as a customer to reserve or order medicines.',
          variant: 'warning',
        });
        return;
      }
      const reservable = (items || []).filter((item) => item.available !== false && item.medicineId);
      if (reservable.length === 0) {
        addToast({
          title: 'Cannot reserve',
          description: 'No reservable medicine items found for this pharmacy.',
          variant: 'warning',
        });
        return;
      }
      const computedTotal =
        Number(totalAmount) ||
        reservable.reduce(
          (sum, it) => sum + Number(it.lineTotal || (Number(it.unitPrice || 0) * Number(it.requestedQuantity || it.quantity || 1))),
          0
        );
      setCheckoutForm((prev) => ({
        ...prev,
        mode: initialMode,
        deliveryPhone: user?.phone || prev.deliveryPhone || '+91 ',
      }));
      if (initialMode === 'delivery' && !checkoutForm.deliveryAddress) {
        fillAddressFromGps(coords.latitude, coords.longitude);
      }
      setCheckoutTarget({ pharmacyId, pharmacyName, items: reservable, totalAmount: computedTotal });
    },
    [token, user, coords, checkoutForm.deliveryAddress, fillAddressFromGps, addToast]
  );

  const openReceiptModal = async (reservationId) => {
    setReceiptOpen(true);
    setReceiptData(null);
    setReceiptLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/customer/reservations/${reservationId}/invoice`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not load receipt');
      }
      setReceiptData(data.invoice);
    } catch (err) {
      setReceiptOpen(false);
      addToast({
        title: 'Receipt unavailable',
        description: err.message || 'Could not load digital receipt.',
        variant: 'error',
      });
    } finally {
      setReceiptLoading(false);
    }
  };

  const submitCheckoutOrder = async (overridePaymentMethod = null, overridePaymentId = null) => {
    if (!checkoutTarget) return;
    const isDelivery = checkoutForm.mode === 'delivery';
    const fullAddress = isDelivery
      ? [checkoutForm.deliveryAddress.trim(), checkoutForm.deliveryPincode.trim()]
          .filter(Boolean)
          .join(', PIN: ')
      : null;

    setCheckoutSubmitting(true);
    try {
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };
      const res = await fetch(`${API_BASE_URL}/api/customer/reservations`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          pharmacyId: checkoutTarget.pharmacyId,
          items: checkoutTarget.items.map((item) => ({
            medicineId: item.medicineId,
            quantity: Math.max(1, Number(item.requestedQuantity || item.quantity || 1)),
          })),
          prescriptionId: activePrescriptionId || null,
          deliveryRequested: isDelivery,
          deliveryAddress: fullAddress,
          deliveryPreferredTime: isDelivery ? checkoutForm.deliveryPreferredTime : null,
          deliveryPhone: checkoutForm.deliveryPhone.trim(),
          deliveryLat: isDelivery && checkoutForm.useGps ? coords.latitude : null,
          deliveryLng: isDelivery && checkoutForm.useGps ? coords.longitude : null,
          paymentMethod: isDelivery ? overridePaymentMethod || checkoutForm.paymentMethod : 'pay_at_store',
          paymentId: isDelivery ? overridePaymentId : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Order failed');
      }
      const createdCount = Array.isArray(data.reservations) ? data.reservations.length : checkoutTarget.items.length;
      const emailSent = Boolean(data.email?.sent);
      const pharmacyNameCopy = checkoutTarget.pharmacyName;
      await loadCustomerData();
      setCheckoutTarget(null);
      setRazorpayOpen(false);
      addToast({
        title: isDelivery ? 'Order Placed (Home Delivery)' : '24-hour reservation held',
        description: isDelivery
          ? `Ordered ${createdCount} item(s) at ${pharmacyNameCopy}. ${
              emailSent
                ? 'Your 6-digit Delivery OTP has been sent to your registered email.'
                : 'Delivery OTP email queued for your registered email (configure SMTP in backend/.env for live delivery).'
            }`
          : `Reserved ${createdCount} item(s) at ${pharmacyNameCopy}. Check Reservations tab.`,
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Order failed',
        description: err.message || 'Could not complete order.',
        variant: 'error',
      });
    } finally {
      setCheckoutSubmitting(false);
    }
  };

  const handleConfirmCheckout = async (e) => {
    e.preventDefault();
    if (!checkoutTarget) return;
    const isDelivery = checkoutForm.mode === 'delivery';
    if (isDelivery && !checkoutForm.deliveryAddress.trim()) {
      addToast({
        title: 'Address required',
        description: 'Please enter your delivery address or click Refresh GPS.',
        variant: 'warning',
      });
      return;
    }
    if (isDelivery && ['upi', 'card', 'net_banking'].includes(checkoutForm.paymentMethod)) {
      setRazorpayOpen(true);
      return;
    }
    await submitCheckoutOrder();
  };

  // Subscribe to real-time WebSocket stock updates
  useState(() => {
    if (import.meta.env.MODE === 'test' || typeof window === 'undefined' || !window.WebSocket) {
      return;
    }
    try {
      const wsUrl = `${API_BASE_URL.replace(/^http/, 'ws')}/ws/stock`;
      const ws = new WebSocket(wsUrl);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'STOCK_UPDATED') {
            addToast({
              title: 'Live stock updated',
              description: `Pharmacy #${msg.pharmacyId} stock changed (${msg.delta > 0 ? `+${msg.delta}` : msg.delta}).`,
              variant: 'info',
            });
          }
        } catch {
          // Ignore malformed WS payloads
        }
      };
    } catch {
      // Ignore WS connection errors when offline
    }
  });

  const toggleFilter = (label) => {
    setSelectedFilters((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const matchesDistanceFilter = (item, limit = maxDistanceKm) => {
    if (limit === 'all') return true;
    const raw = item?.roadDistanceKm ?? item?.distanceKm;
    if (raw === null || raw === undefined || raw === '') return false;
    const dist = Number(raw);
    if (Number.isNaN(dist)) return false;
    if (limit === 'gt100') return dist > 100;
    return dist <= Number(limit);
  };

  const runMultiSearch = useCallback(
    async (itemsToSearch, nextSort = sortBy) => {
      if (!itemsToSearch.length) {
        setMultiResult(null);
        return;
      }
      setSearching(true);
      try {
        const res = await fetch(`${API_BASE_URL}/api/search/multi`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            items: itemsToSearch,
            latitude: coords.latitude,
            longitude: coords.longitude,
            sort: nextSort,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Search failed');
        }
        setMultiResult(data);
        setNearbyPharmacies(null);
      } catch (err) {
        addToast({
          title: 'Search unavailable',
          description: err.message || 'Could not reach search API.',
          variant: 'warning',
        });
      } finally {
        setSearching(false);
      }
    },
    [coords.latitude, coords.longitude, sortBy, addToast]
  );

  const requestBrowserLocation = useCallback(() => {
    if (!navigator?.geolocation) {
      return Promise.resolve({ ok: false, message: 'Geolocation not supported' });
    }
    const attempt = (options) =>
      new Promise((resolve) => {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            resolve({
              ok: true,
              coords: {
                latitude: Number(pos.coords.latitude.toFixed(6)),
                longitude: Number(pos.coords.longitude.toFixed(6)),
              },
            }),
          (err) => resolve({ ok: false, code: err?.code, message: err?.message || 'Location access denied' }),
          options
        );
      });

    return attempt({ enableHighAccuracy: true, timeout: 5000, maximumAge: 30000 }).then((res) => {
      if (res.ok || res.code === 1) return res;
      return attempt({ enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 });
    });
  }, []);

  useEffect(() => {
    if (import.meta.env.MODE === 'test' || !navigator.geolocation) return undefined;
    let active = true;
    requestBrowserLocation().then((res) => {
      if (!active) return;
      if (res.ok) {
        setCoords(res.coords);
        setGpsStatus('gps');
        try {
          localStorage.setItem('mf_last_coords', JSON.stringify(res.coords));
        } catch {
          // ignore
        }
      } else {
        setGpsStatus((prev) => (prev === 'gps' ? prev : 'unavailable'));
      }
    });
    return () => {
      active = false;
    };
  }, [requestBrowserLocation]);

  const runNearbyPharmacySearch = useCallback(
    async (queryText = '') => {
      setSearching(true);
      try {
        let searchCoords = coords;
        const gpsResult = await requestBrowserLocation();
        if (gpsResult.ok) {
          searchCoords = gpsResult.coords;
          setCoords(gpsResult.coords);
          setGpsStatus('gps');
          try {
            localStorage.setItem('mf_last_coords', JSON.stringify(gpsResult.coords));
          } catch {
            // ignore
          }
        } else if (gpsStatus !== 'gps') {
          setGpsStatus('unavailable');
          addToast({
            title: 'GPS location unavailable',
            description: `${gpsResult.message}. Allow browser location permission to see distances from your actual location.`,
            variant: 'warning',
          });
        }

        const qs = new URLSearchParams({
          latitude: String(searchCoords.latitude),
          longitude: String(searchCoords.longitude),
        });
        if (queryText.trim()) {
          qs.set('q', queryText.trim());
        }

        const res = await fetch(`${API_BASE_URL}/api/search/nearby?${qs.toString()}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Nearby pharmacy search failed');
        }
        setMultiResult(null);
        setNearbyPharmacies(Array.isArray(data.pharmacies) ? data.pharmacies : []);
      } catch (err) {
        addToast({
          title: 'Location search unavailable',
          description: err.message || 'Could not reach nearby pharmacy API.',
          variant: 'warning',
        });
      } finally {
        setSearching(false);
      }
    },
    [coords, gpsStatus, addToast, requestBrowserLocation]
  );

  const addMedicineChip = () => {
    const trimmed = medicineInput.trim();
    if (!trimmed) return;
    const qty = Math.max(1, Number.parseInt(quantityInput, 10) || 1);

    setMedicineList((prev) => {
      const existingIdx = prev.findIndex(
        (m) => m.name.toLowerCase() === trimmed.toLowerCase()
      );
      const next =
        existingIdx >= 0
          ? prev.map((m, i) => (i === existingIdx ? { ...m, quantity: m.quantity + qty } : m))
          : [...prev, { name: trimmed, quantity: qty }];
      return next;
    });
    setMedicineInput('');
    setQuantityInput(1);
  };

  const removeMedicineChip = (name) => {
    const next = medicineList.filter((m) => m.name !== name);
    setMedicineList(next);
    if (next.length === 0) {
      setMultiResult(null);
    } else if (multiResult) {
      runMultiSearch(next, sortBy);
    }
  };

  const updateChipQuantity = (name, delta) => {
    const next = medicineList.map((m) =>
      m.name === name ? { ...m, quantity: Math.max(1, m.quantity + delta) } : m
    );
    setMedicineList(next);
    if (multiResult) {
      runMultiSearch(next, sortBy);
    }
  };

  const captureLocation = async () => {
    const res = await requestBrowserLocation();
    if (res.ok) {
      setCoords(res.coords);
      setGpsStatus('gps');
      try {
        localStorage.setItem('mf_last_coords', JSON.stringify(res.coords));
      } catch {
        // ignore
      }
      fillAddressFromGps(res.coords.latitude, res.coords.longitude);
      addToast({
        title: 'Location updated',
        description: 'GPS & delivery address updated from your current position.',
        variant: 'success',
      });
      if (nearbyPharmacies !== null) {
        runNearbyPharmacySearch('');
      } else if (medicineList.length > 0) {
        runMultiSearch(medicineList, sortBy);
      }
    } else {
      addToast({
        title: 'Location permission needed',
        description: `${res.message}. Please allow location access in your browser settings.`,
        variant: 'warning',
      });
    }
  };

  const renderItemBreakdown = (items) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '10px' }}>
      {items.map((item, idx) => (
        <div
          key={`${item.requestedName}-${idx}`}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
            fontSize: 'var(--mf-text-xs)',
            padding: '6px 8px',
            borderRadius: 'var(--mf-radius-sm)',
            backgroundColor: item.available ? 'var(--mf-success-bg)' : 'var(--mf-danger-bg)',
            color: item.available ? 'var(--mf-success-text)' : 'var(--mf-danger-text)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {item.available ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
            <span>
              <strong>{item.requestedName}</strong> × {item.requestedQuantity}
              {item.matchedMedicineName && item.matchedMedicineName !== item.requestedName
                ? ` (${item.matchedMedicineName})`
                : ''}
              {item.pharmacyName ? ` @ ${item.pharmacyName}` : ''}
            </span>
            {item.requiresPrescription && (
              <Badge variant="pending" showIcon={false}>
                Rx required at pickup
              </Badge>
            )}
          </span>
          <span>
            {item.available
              ? `Rs. ${Number(item.lineTotal).toFixed(2)}`
              : 'Missing'}
          </span>
        </div>
      ))}
    </div>
  );

  useEffect(() => {
    assistantEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [assistantMessages, assistantLoading]);

  const sendAssistantMessage = async (rawText) => {
    const text = String(rawText ?? assistantQuery).trim();
    if (!text || assistantLoading) return;

    const historyPayload = assistantMessages
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    const userMsg = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
    };

    setAssistantMessages((prev) => [...prev, userMsg]);
    setAssistantQuery('');
    setAssistantLoading(true);

    try {
      const res = await fetch(`${API_BASE_URL}/api/search/assistant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: text,
          history: historyPayload,
          latitude: coords.latitude,
          longitude: coords.longitude,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setAssistantMessages((prev) => [
          ...prev,
          {
            id: `assistant-${Date.now()}`,
            role: 'assistant',
            content:
              data.message ||
              `Found ${data.recommendations?.length || 0} verified pharmacy match(es).`,
            refused: Boolean(data.refused),
            recommendations: data.recommendations || [],
          },
        ]);
      } else {
        setAssistantMessages((prev) => [
          ...prev,
          {
            id: `assistant-${Date.now()}`,
            role: 'assistant',
            content: 'Sorry, I could not reach the assistant right now. Please try again.',
            refused: true,
            recommendations: [],
          },
        ]);
      }
    } catch {
      setAssistantMessages((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}`,
          role: 'assistant',
          content: 'Network error while contacting MediFind AI. Please try again.',
          refused: true,
          recommendations: [],
        },
      ]);
    } finally {
      setAssistantLoading(false);
    }
  };

  return (
    <CustomerLayout
      activeTab={activeTab}
      onTabChange={setActiveTab}
      onOpenReminders={token ? () => setReminderDrawerOpen(true) : undefined}
      reminderCount={reminders.length}
    >
      {activeTab === 'search' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <Card className="mf-customer-top-card">
            <div className="mf-customer-top-card__header">
              <div>
                <div className="mf-customer-top-card__badge">
                  <span
                    aria-hidden="true"
                    style={{
                      width: '7px',
                      height: '7px',
                      borderRadius: '50%',
                      backgroundColor: '#0f766e',
                    }}
                  />
                  <span>
                    {lang === 'ta'
                      ? 'நேரலை மருந்து இருப்பு • சரிபார்க்கப்பட்ட மருந்தகங்கள்'
                      : 'Live Pharmacy Stock • Verified Stores'}
                  </span>
                </div>
                <h1 className="mf-customer-top-card__title">{t.heading}</h1>
                <p className="mf-customer-top-card__subtitle">{t.subtitle}</p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leftIcon={<Languages size={15} />}
                onClick={() => setLang((prev) => (prev === 'en' ? 'ta' : 'en'))}
              >
                {lang === 'en' ? 'தமிழ்' : 'English'}
              </Button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="mf-search-row">
                <div className="mf-search-medicine-field">
                  <Input
                    label={t.addLabel}
                    placeholder={t.placeholder}
                    leftIcon={<Search size={16} />}
                    value={medicineInput}
                    onChange={(e) => setMedicineInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addMedicineChip();
                      }
                    }}
                  />
                </div>
                <div className="mf-search-qty-field">
                  <Input
                    label="Qty"
                    type="number"
                    min={1}
                    value={quantityInput}
                    onChange={(e) => setQuantityInput(e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  leftIcon={<Plus size={16} />}
                  onClick={addMedicineChip}
                >
                  {t.addBtn}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  leftIcon={<Camera size={16} />}
                  onClick={() => setScanModalOpen(true)}
                >
                  {t.scanBtn}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  leftIcon={<SlidersHorizontal size={16} />}
                  onClick={() => setFilterDrawerOpen(true)}
                >
                  {maxDistanceKm === 'gt100'
                    ? 'Filters (>100 km)'
                    : maxDistanceKm !== 'all'
                      ? `Filters (≤${maxDistanceKm} km)`
                      : 'Filters'}
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  disabled={searching}
                  onClick={() => {
                    const trimmed = medicineInput.trim();
                    if (trimmed) {
                      const qty = Math.max(1, Number.parseInt(quantityInput, 10) || 1);
                      const existingIdx = medicineList.findIndex(
                        (m) => m.name.toLowerCase() === trimmed.toLowerCase()
                      );
                      const nextList =
                        existingIdx >= 0
                          ? medicineList.map((m, i) =>
                              i === existingIdx ? { ...m, quantity: m.quantity + qty } : m
                            )
                          : [...medicineList, { name: trimmed, quantity: qty }];
                      setMedicineList(nextList);
                      setMedicineInput('');
                      setQuantityInput(1);
                      runMultiSearch(nextList, sortBy);
                    } else if (medicineList.length > 0) {
                      runMultiSearch(medicineList, sortBy);
                    } else {
                      runNearbyPharmacySearch('');
                    }
                  }}
                >
                  {searching ? '...' : t.searchBtn}
                </Button>
              </div>

              {medicineList.length > 0 && (
                <div
                  aria-label="Selected medicines"
                  style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}
                >
                  {medicineList.map((item) => (
                    <Chip
                      key={item.name}
                      selected
                      onRemove={() => removeMedicineChip(item.name)}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <span>{item.name}</span>
                        <button
                          type="button"
                          aria-label={`Decrease ${item.name} quantity`}
                          onClick={(e) => {
                            e.stopPropagation();
                            updateChipQuantity(item.name, -1);
                          }}
                          style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: 700 }}
                        >
                          -
                        </button>
                        <span>×{item.quantity}</span>
                        <button
                          type="button"
                          aria-label={`Increase ${item.name} quantity`}
                          onClick={(e) => {
                            e.stopPropagation();
                            updateChipQuantity(item.name, 1);
                          }}
                          style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: 700 }}
                        >
                          +
                        </button>
                      </span>
                    </Chip>
                  ))}
                </div>
              )}
            </div>
          </Card>

          <div className="mf-feature-grid">
            {[
              {
                icon: <Activity size={20} />,
                title: lang === 'ta' ? 'உடனடி இருப்பு' : 'Instant Availability',
                desc: lang === 'ta' ? 'செல்வதற்கு முன் இருப்பைச் சரிபார்க்கவும்' : 'Check live pharmacy stock before you visit',
              },
              {
                icon: <Camera size={20} />,
                title: lang === 'ta' ? 'எளிய Rx அப்லோட்' : 'Easy Rx Upload',
                desc: lang === 'ta' ? 'மருந்துச்சீட்டால் மருந்துகளைத் தேடுங்கள்' : 'Find all medicines directly from your prescription',
              },
              {
                icon: <Navigation size={20} />,
                title: lang === 'ta' ? 'முன்பதிவு & பிக்கப்' : 'Reserve & Pickup',
                desc: lang === 'ta' ? 'காத்திருப்பின்றி மருந்துகளைப் பெறுங்கள்' : 'Book ahead & skip the counter queue',
              },
            ].map((feat) => (
              <div key={feat.title} className="mf-feature-card">
                <span aria-hidden="true" className="mf-feature-card__icon">
                  {feat.icon}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div
                    style={{
                      fontSize: 'var(--mf-text-sm)',
                      fontWeight: 700,
                      color: 'var(--mf-text)',
                    }}
                  >
                    {feat.title}
                  </div>
                  <div
                    style={{
                      marginTop: '4px',
                      fontSize: 'var(--mf-text-xs)',
                      color: 'var(--mf-text-muted)',
                      lineHeight: 1.45,
                    }}
                  >
                    {feat.desc}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mf-customer-results">
          {multiResult ? (
            (() => {
              const filteredSingleStops = (multiResult.singleStopPharmacies || []).filter((ph) =>
                matchesDistanceFilter(ph)
              );
              const filteredMatches = (multiResult.pharmacyMatches || []).filter((ph) =>
                matchesDistanceFilter(ph)
              );
              const filteredBestCombo =
                multiResult.bestCombination &&
                multiResult.bestCombination.pharmacies?.every((stop) => matchesDistanceFilter(stop))
                  ? multiResult.bestCombination
                  : null;
              return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {multiResult.drugInteractions?.length > 0 && (
                <Card>
                  <CardHeader>
                    <div>
                      <CardTitle>Drug Interaction Check</CardTitle>
                      <CardDescription>
                        Checked strictly against the curated openFDA / RxNorm dataset.
                      </CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {multiResult.drugInteractions.map((inter, idx) => (
                        <div
                          key={idx}
                          style={{
                            padding: '10px 12px',
                            borderRadius: 'var(--mf-radius-sm)',
                            border: '1px solid var(--mf-border)',
                            fontSize: 'var(--mf-text-xs)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                            <span>{inter.pair.join(' + ')}</span>
                            <Badge variant={inter.status === 'interaction_found' ? 'rejected' : 'pending'} showIcon={false}>
                              {inter.status === 'interaction_found' ? inter.severity : 'no information available'}
                            </Badge>
                          </div>
                          <div style={{ marginTop: '4px', color: 'var(--mf-text-muted)' }}>
                            {inter.description}
                          </div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Nearby Verified Pharmacies Map</CardTitle>
                    <CardDescription>
                      Interactive OpenStreetMap view with your location pin and verified pharmacy pins.
                    </CardDescription>
                  </div>
                </CardHeader>
                <CardContent>
                  <PharmacyMap
                    customerCoords={coords}
                    pharmacies={
                      filteredSingleStops.length > 0
                        ? filteredSingleStops
                        : filteredMatches
                    }
                  />
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div>
                    <CardTitle>Single-stop Pharmacies</CardTitle>
                    <CardDescription>
                      Verified pharmacies that have ALL requested medicines in the required quantity.
                    </CardDescription>
                  </div>
                  <Badge variant="verified" showIcon={false}>
                    {filteredSingleStops.length} found
                  </Badge>
                </CardHeader>
                <CardContent>
                  {filteredSingleStops.length > 0 ? (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                        gap: '16px',
                      }}
                    >
                      {filteredSingleStops.map((ph) => (
                        <Card key={ph.pharmacyId} compact>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                            <div>
                              <div style={{ fontWeight: 700 }}>{ph.pharmacyName}</div>
                              <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                                {ph.address}, {ph.city}
                              </div>
                              <div style={{ fontSize: 'var(--mf-text-xs)', marginTop: '4px' }}>
                                <strong>Road:</strong> {ph.roadDistanceKm ?? ph.distanceKm} km •{' '}
                                <strong>Travel time:</strong> {ph.travelTimeMinutes ?? '~'} min •{' '}
                                <strong>Straight-line:</strong> {ph.straightLineKm ?? ph.distanceKm} km
                                {ph.approximateDistance && (
                                  <span style={{ color: 'var(--mf-warning-text)', marginLeft: '6px' }}>
                                    (approximate distance)
                                  </span>
                                )}
                              </div>
                            </div>
                            <Badge variant="verified">1 stop</Badge>
                          </div>
                          {renderItemBreakdown(ph.items)}
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: '8px',
                              marginTop: '12px',
                              fontWeight: 600,
                            }}
                          >
                            <span>Total: Rs. {Number(ph.totalPrice).toFixed(2)}</span>
                            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                              <a
                                href={buildDirectionsUrl(
                                  coords.latitude,
                                  coords.longitude,
                                  ph.latitude,
                                  ph.longitude
                                )}
                                target="_blank"
                                rel="noreferrer"
                                className="mf-btn mf-btn--ghost mf-btn--sm"
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                              >
                                <ExternalLink size={14} />
                                <span>Directions</span>
                              </a>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() =>
                                  reserveItemsAtPharmacy(ph.pharmacyId, ph.pharmacyName, ph.items, 'pickup', ph.totalPrice)
                                }
                              >
                                Reserve (Pickup)
                              </Button>
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={() =>
                                  reserveItemsAtPharmacy(ph.pharmacyId, ph.pharmacyName, ph.items, 'delivery', ph.totalPrice)
                                }
                              >
                                Home Delivery
                              </Button>
                            </div>
                          </div>
                        </Card>
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      title="No single pharmacy has all items"
                      description="See the best multi-stop combination below to cover your full list."
                    />
                  )}
                </CardContent>
              </Card>

              {filteredBestCombo && (
                <Card>
                  <CardHeader>
                    <div>
                      <CardTitle>Best Combination</CardTitle>
                      <CardDescription>
                        Smallest set of nearby verified pharmacies (up to 3 stops) covering all requested medicines.
                      </CardDescription>
                    </div>
                    <Badge variant="pending" showIcon={false}>
                      {filteredBestCombo.stops} stops • {filteredBestCombo.totalDistanceKm} km • Rs.{' '}
                      {Number(filteredBestCombo.totalPrice).toFixed(2)}
                    </Badge>
                  </CardHeader>
                  <CardContent>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px' }}>
                      {filteredBestCombo.pharmacies.map((stop, idx) => (
                        <Badge key={stop.pharmacyId} variant="verified" showIcon={false}>
                          Stop {idx + 1}: {stop.pharmacyName} ({stop.distanceKm} km)
                        </Badge>
                      ))}
                    </div>
                    {renderItemBreakdown(filteredBestCombo.items)}
                  </CardContent>
                </Card>
              )}

              {multiResult.substituteSuggestions?.length > 0 && (
                <Card>
                  <CardHeader>
                    <div>
                      <CardTitle>Substitute Suggestions</CardTitle>
                      <CardDescription>
                        Same generic ingredient and exact same strength for out-of-stock medicines.
                      </CardDescription>
                    </div>
                    <Badge variant="pending" showIcon={false}>
                      Ask your pharmacist or doctor before switching brands
                    </Badge>
                  </CardHeader>
                  <CardContent>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                      {multiResult.substituteSuggestions.map((group) => (
                        <div key={group.requestedName}>
                          <div style={{ fontWeight: 600, fontSize: 'var(--mf-text-sm)', marginBottom: '8px' }}>
                            For {group.requestedName}
                            {group.targetIngredient ? ` (${group.targetIngredient} ${group.targetStrength || ''})` : ''}:
                          </div>
                          {(() => {
                            const filteredSubs = (group.substitutes || []).filter((sub) =>
                              matchesDistanceFilter(sub)
                            );
                            return filteredSubs.length > 0 ? (
                            <div
                              style={{
                                display: 'grid',
                                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                                gap: '12px',
                              }}
                            >
                              {filteredSubs.map((sub, idx) => (
                                <Card key={`${sub.pharmacyId}-${sub.medicineId}-${idx}`} compact>
                                  <div style={{ fontWeight: 700 }}>{sub.medicineName}</div>
                                  <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                                    {sub.genericIngredient} • {sub.strength}
                                  </div>
                                  <div style={{ fontSize: 'var(--mf-text-xs)', marginTop: '6px' }}>
                                    <strong>{sub.pharmacyName}</strong> ({sub.distanceKm} km) • {sub.availableQuantity} units
                                  </div>
                                  <div style={{ fontSize: 'var(--mf-text-xs)', marginTop: '4px' }}>
                                    <strong>Rs. {Number(sub.unitPrice).toFixed(2)}</strong>{' '}
                                    <span>
                                      ({sub.priceDifference <= 0 ? '' : '+'}
                                      Rs. {Number(sub.priceDifference).toFixed(2)} vs requested)
                                    </span>
                                  </div>
                                </Card>
                              ))}
                            </div>
                          ) : (
                            <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                              No same-ingredient, same-strength substitutes currently in stock within selected distance.
                            </div>
                          );
                          })()}
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {multiResult.pharmacyMatches?.length > 0 && (
                <Card>
                  <CardHeader>
                    <div>
                      <CardTitle>Per-Pharmacy Availability & Missing Items</CardTitle>
                      <CardDescription>
                        Itemized stock status and missing medicines across nearby verified pharmacies.
                      </CardDescription>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                        gap: '16px',
                      }}
                    >
                      {multiResult.pharmacyMatches.map((ph) => (
                        <Card key={ph.pharmacyId} compact>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                            <div>
                              <div style={{ fontWeight: 700 }}>{ph.pharmacyName}</div>
                              <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                                Road: {ph.roadDistanceKm ?? ph.distanceKm} km ({ph.travelTimeMinutes ?? '~'} min) • Straight-line: {ph.straightLineKm ?? ph.distanceKm} km
                                {ph.approximateDistance ? ' (approximate distance)' : ''}
                              </div>
                              <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                                Available total: Rs. {Number(ph.totalPrice).toFixed(2)}
                              </div>
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                              {ph.missingItems.length > 0 ? (
                                <Badge variant="pending" showIcon={false}>
                                  {ph.missingItems.length} missing
                                </Badge>
                              ) : (
                                <Badge variant="verified">Complete</Badge>
                              )}
                              <a
                                href={buildDirectionsUrl(
                                  coords.latitude,
                                  coords.longitude,
                                  ph.latitude,
                                  ph.longitude
                                )}
                                target="_blank"
                                rel="noreferrer"
                                style={{ fontSize: 'var(--mf-text-xs)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                              >
                                <ExternalLink size={12} />
                                <span>Directions</span>
                              </a>
                            </div>
                          </div>
                          {renderItemBreakdown(ph.items)}
                          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' }}>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                reserveItemsAtPharmacy(ph.pharmacyId, ph.pharmacyName, ph.items, 'pickup', ph.totalPrice)
                              }
                            >
                              Reserve (Pickup)
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() =>
                                reserveItemsAtPharmacy(ph.pharmacyId, ph.pharmacyName, ph.items, 'delivery', ph.totalPrice)
                              }
                            >
                              Home Delivery
                            </Button>
                          </div>
                        </Card>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
              );
            })()
          ) : nearbyPharmacies !== null ? (
            (() => {
              const filteredNearby = nearbyPharmacies.filter((ph) => {
                if (selectedFilters.includes('Open Now') && !ph.isOpen) return false;
                return matchesDistanceFilter(ph);
              });
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <Card>
                    <CardHeader>
                      <div>
                        <CardTitle>Nearby Verified Pharmacies Map</CardTitle>
                        <CardDescription>
                          {gpsStatus === 'gps'
                            ? `Showing distances from your GPS location (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}).`
                            : `GPS unavailable — showing distances from default Chennai coordinates (${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}). Allow browser location access or click "Use GPS".`}
                        </CardDescription>
                      </div>
                      <Badge variant="verified" showIcon={false}>
                        {filteredNearby.length} found
                      </Badge>
                    </CardHeader>
                    <CardContent>
                      <PharmacyMap customerCoords={coords} pharmacies={filteredNearby} />
                    </CardContent>
                  </Card>

                  {filteredNearby.length > 0 ? (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                        gap: '16px',
                      }}
                    >
                      {filteredNearby.map((ph) => (
                        <div key={ph.pharmacyId} style={{ display: 'flex', flexDirection: 'column', gap: '12px', height: '100%' }}>
                          <MapCard
                            pharmacyName={ph.pharmacyName}
                            address={`${ph.address}${ph.city ? `, ${ph.city}` : ''}`}
                            distanceKm={ph.distanceKm ?? '—'}
                            etaMinutes={ph.etaMinutes ?? '—'}
                            coordinates={
                              ph.latitude !== null && ph.longitude !== null
                                ? `${ph.latitude.toFixed(4)}° N, ${ph.longitude.toFixed(4)}° E`
                                : undefined
                            }
                            verified={ph.verified}
                            openNow={ph.isOpen}
                            onDirections={() => {
                              const url = buildDirectionsUrl(
                                coords.latitude,
                                coords.longitude,
                                ph.latitude,
                                ph.longitude
                              );
                              if (url) {
                                window.open(url, '_blank', 'noopener,noreferrer');
                              } else {
                                addToast({
                                  title: 'Route preview',
                                  description: `${ph.pharmacyName} coordinates unavailable.`,
                                  variant: 'info',
                                });
                              }
                            }}
                          />
                          <Card compact>
                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '8px',
                              }}
                            >
                              <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                                {ph.availableMedicinesCount} medicines in stock
                              </div>
                              <Badge variant={ph.isOpen ? 'verified' : 'pending'} showIcon={false}>
                                {ph.isOpen ? 'Open Now' : 'Closed'}
                              </Badge>
                            </div>
                          </Card>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyState
                      icon={<MapPin size={22} />}
                      title="No nearby pharmacies match your filters"
                      description="Try removing the 'Open Now' or 'Under 3 km' filter, or clear the search box."
                    />
                  )}
                </div>
              );
            })()
          ) : (
            <EmptyState
              icon={<Search size={24} />}
              title={lang === 'ta' ? 'மருந்துகள் அல்லது அருகிலுள்ள மருந்தகங்களைத் தேடுங்கள்' : 'Search medicines or find nearby pharmacies'}
              description={
                lang === 'ta'
                  ? 'மேலே மருந்து பெயரைச் சேர்த்து Search செய்யவும், அல்லது Nearby Pharmacies பட்டனை கிளிக் செய்யவும்.'
                  : 'Add one or more medicines above to search stock, or click Nearby Pharmacies to find verified pharmacies around you.'
              }
              action={
                <Button
                  type="button"
                  variant="secondary"
                  leftIcon={<MapPin size={16} />}
                  disabled={searching}
                  onClick={() => runNearbyPharmacySearch('')}
                >
                  {t.locationSearchBtn}
                </Button>
              }
            />
          )}
          </div>
        </div>
      )}

      {activeTab === 'reservations' && (() => {
        const groupedReservations = Object.values(
          reservations.reduce((acc, row) => {
            const key = row.order_group_id || `single-${row.id}`;
            if (!acc[key]) {
              acc[key] = { ...row, groupKey: key, itemsSummary: [`${row.medicine_name} × ${row.quantity}`] };
            } else {
              acc[key].itemsSummary.push(`${row.medicine_name} × ${row.quantity}`);
            }
            return acc;
          }, {})
        );

        const activeCount = groupedReservations.filter((r) => ['reserved', 'ready_for_pickup'].includes(r.status)).length;
        const collectedCount = groupedReservations.filter((r) => r.status === 'collected').length;
        const cancelledCount = groupedReservations.filter((r) => ['cancelled', 'expired'].includes(r.status)).length;

        const searchTerm = reservationSearch.trim().toLowerCase();
        const now = new Date();

        const filteredReservations = groupedReservations.filter((r) => {
          if (reservationFilter === 'active' && !['reserved', 'ready_for_pickup'].includes(r.status)) return false;
          if (reservationFilter === 'collected' && r.status !== 'collected') return false;
          if (reservationFilter === 'cancelled' && !['cancelled', 'expired'].includes(r.status)) return false;

          if (searchTerm) {
            const haystack = `${r.itemsSummary.join(' ')} ${r.pharmacy_name || ''} ${r.pickup_code || ''}`.toLowerCase();
            if (!haystack.includes(searchTerm)) return false;
          }

          if (reservationMonthFilter !== 'all') {
            const rawDate = r.created_at || r.reserved_at || r.updated_at;
            if (rawDate) {
              const d = new Date(rawDate);
              if (!Number.isNaN(d.getTime())) {
                if (reservationMonthFilter === 'this_month') {
                  if (d.getMonth() !== now.getMonth() || d.getFullYear() !== now.getFullYear()) return false;
                } else if (reservationMonthFilter === 'last_3_months') {
                  const threeMonthsAgo = new Date(now);
                  threeMonthsAgo.setMonth(now.getMonth() - 3);
                  if (d < threeMonthsAgo) return false;
                }
              }
            }
          }

          return true;
        });

        const ITEMS_PER_PAGE = 4;
        const totalPages = Math.max(1, Math.ceil(filteredReservations.length / ITEMS_PER_PAGE));
        const safePage = Math.min(reservationPage, totalPages);
        const startIdx = (safePage - 1) * ITEMS_PER_PAGE;
        const visibleReservations = filteredReservations.slice(startIdx, startIdx + ITEMS_PER_PAGE);

        const getStatusBadgeVariant = (status) => {
          if (status === 'collected') return 'verified';
          if (['cancelled', 'expired'].includes(status)) return 'rejected';
          return 'pending';
        };

        return (
        <div className="mf-customer-results" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <Card>
            <CardHeader>
              <div>
                <CardTitle>My Reservations</CardTitle>
                <CardDescription>
                  Track active pickups, deliveries, and past orders.
                </CardDescription>
              </div>
              <Badge variant="pending">{groupedReservations.length} Total</Badge>
            </CardHeader>
            <CardContent>
              {groupedReservations.length === 0 ? (
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '12px',
                    padding: '14px',
                    borderRadius: 'var(--mf-radius-md)',
                    border: '1px solid var(--mf-border)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <CalendarClock size={20} style={{ color: 'var(--mf-primary-text)' }} />
                    <div>
                      <div style={{ fontWeight: 600 }}>No live reservations yet</div>
                      <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                        Sign in and reserve medicines from verified pharmacies to track pickup or delivery.
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {[
                      { id: 'active', label: `Active (${activeCount})` },
                      { id: 'all', label: `All (${groupedReservations.length})` },
                      { id: 'collected', label: `Collected (${collectedCount})` },
                      { id: 'cancelled', label: `Cancelled (${cancelledCount})` },
                    ].map((tab) => (
                      <Chip
                        key={tab.id}
                        selected={reservationFilter === tab.id}
                        onClick={() => {
                          setReservationFilter(tab.id);
                          setReservationPage(1);
                        }}
                      >
                        {tab.label}
                      </Chip>
                    ))}
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                    <div style={{ flex: '1 1 220px' }}>
                      <Input
                        placeholder="Search by medicine, pharmacy, or code (MF-...)"
                        value={reservationSearch}
                        onChange={(e) => {
                          setReservationSearch(e.target.value);
                          setReservationPage(1);
                        }}
                      />
                    </div>
                    <div style={{ minWidth: '160px' }}>
                      <Select
                        aria-label="Filter reservations by date"
                        value={reservationMonthFilter}
                        onChange={(e) => {
                          setReservationMonthFilter(e.target.value);
                          setReservationPage(1);
                        }}
                        options={[
                          { value: 'all', label: 'All Time' },
                          { value: 'this_month', label: 'This Month' },
                          { value: 'last_3_months', label: 'Last 3 Months' },
                        ]}
                      />
                    </div>
                  </div>

                  {filteredReservations.length === 0 ? (
                    <div
                      style={{
                        padding: '16px',
                        borderRadius: 'var(--mf-radius-md)',
                        border: '1px solid var(--mf-border)',
                        textAlign: 'center',
                        fontSize: 'var(--mf-text-sm)',
                        color: 'var(--mf-text-muted)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        gap: '10px',
                      }}
                    >
                      <span>No {reservationFilter === 'all' ? '' : `${reservationFilter} `}reservations found.</span>
                      {reservationFilter === 'active' && groupedReservations.length > 0 && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setReservationFilter('all');
                            setReservationPage(1);
                          }}
                        >
                          View All ({groupedReservations.length})
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {visibleReservations.map((r) => {
                        const isExpanded = Boolean(expandedReservationKeys[r.groupKey]);
                        const toggleExpanded = () =>
                          setExpandedReservationKeys((prev) => ({
                            ...prev,
                            [r.groupKey]: !prev[r.groupKey],
                          }));

                        return (
                          <div
                            key={r.groupKey}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '10px',
                              padding: '14px',
                              borderRadius: 'var(--mf-radius-md)',
                              border: '1px solid var(--mf-border)',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 600, fontSize: 'var(--mf-text-sm)' }}>
                                  {r.itemsSummary.join(', ')}
                                </div>
                                <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)', marginTop: '2px' }}>
                                  {r.pharmacy_name} • Code: <strong>{r.pickup_code}</strong>
                                </div>
                              </div>
                              <Badge variant={getStatusBadgeVariant(r.status)}>
                                {r.status.replace(/_/g, ' ')}
                              </Badge>
                            </div>

                            <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                              {r.delivery_requested
                                ? `Delivery (${String(r.delivery_status || 'requested').replace(/_/g, ' ')})`
                                : 'Store Pickup'}
                              {r.payment_method
                                ? ` • ${String(r.payment_method).toUpperCase().replace(/_/g, ' ')} (${r.payment_status || 'pending'})`
                                : ''}
                            </div>

                            {r.delivery_requested && r.delivery_status !== 'delivered' && r.delivery_status !== 'declined' && r.status !== 'cancelled' && (
                              <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-primary-text)', fontWeight: 600 }}>
                                {r.delivery_otp
                                  ? `Delivery OTP: ${r.delivery_otp} (Share this 6-digit OTP at delivery)`
                                  : 'Delivery OTP sent to your registered email'}
                              </div>
                            )}

                            {isExpanded && (
                              <div
                                style={{
                                  padding: '10px 12px',
                                  borderRadius: 'var(--mf-radius-sm, 6px)',
                                  backgroundColor: 'var(--mf-surface)',
                                  border: '1px solid var(--mf-border)',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '6px',
                                  fontSize: 'var(--mf-text-xs)',
                                  color: 'var(--mf-text-muted)',
                                }}
                              >
                                {r.delivery_requested && r.delivery_address ? (
                                  <div>
                                    <strong style={{ color: 'var(--mf-text)' }}>Delivery Address:</strong> {r.delivery_address}
                                    {r.delivery_phone ? ` • ${r.delivery_phone}` : ''}
                                  </div>
                                ) : (
                                  <div>
                                    <strong style={{ color: 'var(--mf-text)' }}>Fulfillment:</strong> Store Pickup at {r.pharmacy_name}
                                  </div>
                                )}
                                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => {
                                      setReportTarget(r);
                                      setReportReason('');
                                    }}
                                  >
                                    Report Pharmacy
                                  </Button>
                                </div>
                              </div>
                            )}

                            <div
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: '8px',
                                paddingTop: '8px',
                                borderTop: '1px solid var(--mf-border)',
                              }}
                            >
                              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                                {r.payment_status === 'paid' && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => openReceiptModal(r.id)}
                                  >
                                    Receipt / PDF
                                  </Button>
                                )}
                                {['reserved', 'ready_for_pickup'].includes(r.status) && r.delivery_status !== 'delivered' && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={async () => {
                                      await fetch(`${API_BASE_URL}/api/customer/reservations/${r.id}/cancel`, {
                                        method: 'POST',
                                        headers: { Authorization: `Bearer ${token}` },
                                      });
                                      loadCustomerData();
                                    }}
                                  >
                                    Cancel
                                  </Button>
                                )}
                                {r.status === 'collected' && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => {
                                      setReviewTarget(r);
                                      setReviewForm({ rating: 5, comment: '' });
                                    }}
                                  >
                                    Rate & Review
                                  </Button>
                                )}
                              </div>

                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={toggleExpanded}
                              >
                                <span>{isExpanded ? 'Hide Details' : 'View Details'}</span>
                                {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                              </Button>
                            </div>
                          </div>
                        );
                      })}

                      {totalPages > 1 && (
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '10px',
                            paddingTop: '6px',
                          }}
                        >
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={safePage <= 1}
                            onClick={() => setReservationPage((p) => Math.max(1, p - 1))}
                          >
                            Prev
                          </Button>
                          <span style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                            Page {safePage} of {totalPages} ({filteredReservations.length} orders)
                          </span>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={safePage >= totalPages}
                            onClick={() => setReservationPage((p) => Math.min(totalPages, p + 1))}
                          >
                            Next
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          <Modal
            open={Boolean(reviewTarget)}
            onClose={() => setReviewTarget(null)}
            title={`Review ${reviewTarget?.pharmacy_name || ''}`}
            description="Only customers with a collected reservation can submit a review."
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <Select
                label="Rating"
                value={String(reviewForm.rating)}
                onChange={(e) => setReviewForm({ ...reviewForm, rating: Number(e.target.value) })}
                options={[
                  { value: '5', label: '5 - Excellent' },
                  { value: '4', label: '4 - Good' },
                  { value: '3', label: '3 - Average' },
                  { value: '2', label: '2 - Poor' },
                  { value: '1', label: '1 - Very Poor' },
                ]}
              />
              <Input
                label="Review Comment"
                value={reviewForm.comment}
                onChange={(e) => setReviewForm({ ...reviewForm, comment: e.target.value })}
                placeholder="Fast pickup and genuine stock."
              />
              <Button
                variant="primary"
                onClick={async () => {
                  const res = await apiFetch(
                    `${API_BASE_URL}/api/customer/pharmacies/${reviewTarget.pharmacy_id}/reviews`,
                    {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify(reviewForm),
                    }
                  );
                  const data = await res.json();
                  if (!res.ok) {
                    addToast({ title: 'Review rejected', description: data.error, variant: 'error' });
                    return;
                  }
                  setReviewTarget(null);
                  addToast({ title: 'Review submitted', variant: 'success' });
                }}
              >
                Submit Review
              </Button>
            </div>
          </Modal>

          <Modal
            open={Boolean(reportTarget)}
            onClose={() => setReportTarget(null)}
            title={`Report ${reportTarget?.pharmacy_name || ''}`}
            description="Pharmacies reaching 3 open complaints are auto-suspended pending admin review."
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <Input
                label="Complaint Reason"
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="e.g., Overcharged above MRP or refused valid pickup"
              />
              <Button
                variant="primary"
                onClick={async () => {
                  const res = await apiFetch(
                    `${API_BASE_URL}/api/customer/pharmacies/${reportTarget.pharmacy_id}/report`,
                    {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${token}`,
                      },
                      body: JSON.stringify({ reason: reportReason }),
                    }
                  );
                  const data = await res.json();
                  if (!res.ok) {
                    addToast({ title: 'Report failed', description: data.error, variant: 'error' });
                    return;
                  }
                  setReportTarget(null);
                  addToast({
                    title: 'Complaint recorded',
                    description: data.autoSuspended
                      ? 'Pharmacy was auto-suspended pending admin review.'
                      : 'Thank you for helping keep MediFind safe.',
                    variant: 'warning',
                  });
                }}
              >
                Submit Complaint
              </Button>
            </div>
          </Modal>
        </div>
        );
      })()}

      {activeTab === 'reminders' && (
        <div className="mf-customer-results" style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <Card>
            <CardHeader>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap', width: '100%' }}>
                <div>
                  <CardTitle>Set Medicine Reminder</CardTitle>
                  <CardDescription>
                    Set one or multiple daily times for your medicine. View, edit, or delete saved reminders in the sidebar.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setReminderDrawerOpen(true)}
                  disabled={!token}
                >
                  <CalendarClock size={15} />
                  <span>Saved Reminders ({reminders.length})</span>
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!token) return;
                  const timesToSave =
                    reminderForm.reminderTimes.length > 0
                      ? reminderForm.reminderTimes
                      : [reminderForm.reminderTime || '09:00'];
                  const res = await apiFetch(`${API_BASE_URL}/api/customer/reminders`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${token}`,
                    },
                    body: JSON.stringify({
                      medicineName: reminderForm.medicineName,
                      dosage: reminderForm.dosage,
                      reminderTime: timesToSave[0],
                      reminderTimes: timesToSave,
                      totalDays: reminderForm.totalDays,
                      notifyEmail: reminderForm.notifyEmail,
                    }),
                  });
                  if (res.ok) {
                    const wasEmailEnabled = reminderForm.notifyEmail;
                    setReminderForm({
                      medicineName: '',
                      dosage: '1 tablet after food',
                      reminderTime: '09:00',
                      reminderTimes: [],
                      totalDays: '7',
                      notifyEmail: true,
                    });
                    addToast({
                      title: timesToSave.length > 1 ? `${timesToSave.length} reminders saved` : 'Reminder saved',
                      description: wasEmailEnabled
                        ? `Scheduled for ${timesToSave.join(', ')}. Email & in-app alert will trigger once at each set time.`
                        : `In-app reminder scheduled for ${timesToSave.join(', ')}.`,
                      variant: 'success',
                    });
                    loadCustomerData();
                  }
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                  <Input
                    label="Medicine"
                    value={reminderForm.medicineName}
                    onChange={(e) => setReminderForm({ ...reminderForm, medicineName: e.target.value })}
                    placeholder="Amoxicillin 250mg"
                    required
                  />
                  <Input
                    label="Dosage"
                    value={reminderForm.dosage}
                    onChange={(e) => setReminderForm({ ...reminderForm, dosage: e.target.value })}
                    required
                  />
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px' }}>
                    <div style={{ flex: 1 }}>
                      <Input
                        label="Time"
                        type="time"
                        value={reminderForm.reminderTime}
                        onChange={(e) => setReminderForm({ ...reminderForm, reminderTime: e.target.value })}
                        required={reminderForm.reminderTimes.length === 0}
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        const t = String(reminderForm.reminderTime || '').trim();
                        if (!t) return;
                        if (reminderForm.reminderTimes.includes(t)) return;
                        setReminderForm({
                          ...reminderForm,
                          reminderTimes: [...reminderForm.reminderTimes, t].sort(),
                        });
                      }}
                      title="Add another time"
                      style={{ height: '38px' }}
                    >
                      <Plus size={15} />
                      <span>Add Time</span>
                    </Button>
                  </div>
                  <Input
                    label="Days"
                    type="number"
                    min={1}
                    value={reminderForm.totalDays}
                    onChange={(e) => setReminderForm({ ...reminderForm, totalDays: e.target.value })}
                    required
                  />
                </div>

                {reminderForm.reminderTimes.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                      Scheduled times:
                    </span>
                    {reminderForm.reminderTimes.map((t) => (
                      <span
                        key={t}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '4px 10px',
                          borderRadius: '999px',
                          backgroundColor: 'var(--mf-surface)',
                          color: 'var(--mf-text)',
                          border: '1px solid var(--mf-border)',
                          fontSize: 'var(--mf-text-xs)',
                          fontWeight: 600,
                        }}
                      >
                        <span>{t}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setReminderForm({
                              ...reminderForm,
                              reminderTimes: reminderForm.reminderTimes.filter((item) => item !== t),
                            })
                          }
                          aria-label={`Cancel ${t}`}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            cursor: 'pointer',
                            padding: 0,
                            display: 'inline-flex',
                            color: 'var(--mf-text-muted)',
                          }}
                        >
                          <XCircle size={14} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: 'var(--mf-text-xs)', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(reminderForm.notifyEmail)}
                      onChange={(e) => setReminderForm({ ...reminderForm, notifyEmail: e.target.checked })}
                    />
                    <span>Send reminder to my registered Email</span>
                  </label>
                  <Button type="submit" variant="primary" disabled={!token}>
                    Add Reminder
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'assistant' && (
        <div className="mf-customer-results">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>MediFind AI Assistant</CardTitle>
                <CardDescription>
                  Multi-turn chat for medicine availability, generic equivalents, and symptom guidance.
                </CardDescription>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {assistantMessages.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setAssistantMessages([])}
                  >
                    Clear Chat
                  </Button>
                )}
                <Bot size={20} style={{ color: 'var(--mf-primary-text)' }} />
              </div>
            </CardHeader>
            <CardContent style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div
                role="note"
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: 'var(--mf-radius-md)',
                  backgroundColor: 'var(--mf-info-bg)',
                  color: 'var(--mf-info-text)',
                  border: '1px solid var(--mf-info-border)',
                  fontSize: 'var(--mf-text-xs)',
                }}
              >
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                <span>
                  Medical Disclaimer: MediFind AI supports decisions only and never replaces a licensed pharmacist or doctor.
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  minHeight: '280px',
                  maxHeight: '440px',
                  overflowY: 'auto',
                  padding: '12px',
                  borderRadius: 'var(--mf-radius-md)',
                  border: '1px solid var(--mf-border)',
                  backgroundColor: 'var(--mf-surface)',
                }}
              >
                {assistantMessages.length === 0 ? (
                  <div
                    style={{
                      margin: 'auto',
                      textAlign: 'center',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '16px',
                      maxWidth: '460px',
                    }}
                  >
                    <Bot size={28} style={{ color: 'var(--mf-primary-text)' }} />
                    <div style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                      Ask any follow-up questions continuously in English, Tamil, or Tanglish.
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '8px' }}>
                      {[
                        'Rendu naala stomach pain and body pain',
                        'Generic for Crocin',
                        'Kaichal mathirai nearby',
                        'How to reserve a medicine?',
                      ].map((sample) => (
                        <Chip
                          key={sample}
                          onClick={() => sendAssistantMessage(sample)}
                        >
                          {sample}
                        </Chip>
                      ))}
                    </div>
                  </div>
                ) : (
                  <>
                    {assistantMessages.map((msg) => {
                      const isUser = msg.role === 'user';
                      return (
                        <div
                          key={msg.id}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: isUser ? 'flex-end' : 'flex-start',
                            gap: '8px',
                          }}
                        >
                          <div
                            style={{
                              maxWidth: '85%',
                              padding: '10px 14px',
                              borderRadius: '14px',
                              fontSize: 'var(--mf-text-sm)',
                              lineHeight: 1.5,
                              whiteSpace: 'pre-wrap',
                              backgroundColor: isUser
                                ? 'var(--mf-primary)'
                                : msg.refused
                                  ? 'var(--mf-danger-bg)'
                                  : 'var(--mf-bg)',
                              color: isUser
                                ? '#ffffff'
                                : msg.refused
                                  ? 'var(--mf-danger-text)'
                                  : 'var(--mf-text)',
                              border: isUser
                                ? 'none'
                                : msg.refused
                                  ? '1px solid var(--mf-danger-border)'
                                  : '1px solid var(--mf-border)',
                            }}
                          >
                            {msg.content}
                          </div>

                          {!isUser && msg.recommendations?.length > 0 && (
                            <div style={{ display: 'grid', gap: '6px', width: '100%', maxWidth: '85%' }}>
                              <div style={{ fontSize: 'var(--mf-text-xs)', fontWeight: 600, color: 'var(--mf-text-muted)' }}>
                                Verified Pharmacy Matches ({msg.recommendations.length})
                              </div>
                              {msg.recommendations.slice(0, 4).map((rec, idx) => (
                                <div
                                  key={`${msg.id}-${rec.pharmacy_id}-${rec.medicine_id || rec.medicine_name}-${idx}`}
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    padding: '8px 12px',
                                    borderRadius: 'var(--mf-radius-md)',
                                    border: '1px solid var(--mf-border)',
                                    backgroundColor: 'var(--mf-bg)',
                                  }}
                                >
                                  <div>
                                    <div style={{ fontWeight: 600, fontSize: 'var(--mf-text-xs)' }}>{rec.medicine_name}</div>
                                    <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                                      {rec.pharmacy_name} • {rec.city} • {rec.quantity} in stock
                                    </div>
                                  </div>
                                  <Badge variant="verified" showIcon={false}>
                                    ₹{Number(rec.unit_price || 0).toFixed(2)}
                                  </Badge>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {assistantLoading && (
                      <div
                        style={{
                          alignSelf: 'flex-start',
                          padding: '10px 14px',
                          borderRadius: '14px',
                          fontSize: 'var(--mf-text-xs)',
                          color: 'var(--mf-text-muted)',
                          border: '1px solid var(--mf-border)',
                          backgroundColor: 'var(--mf-bg)',
                        }}
                      >
                        Thinking...
                      </div>
                    )}
                    <div ref={assistantEndRef} />
                  </>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendAssistantMessage();
                }}
                style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}
              >
                <div style={{ flex: 1 }}>
                  <Input
                    aria-label="Ask about a medicine or alternative"
                    placeholder="Type a message or follow-up question..."
                    leftIcon={<Pill size={16} />}
                    value={assistantQuery}
                    onChange={(e) => setAssistantQuery(e.target.value)}
                  />
                </div>
                <Button type="submit" variant="primary" disabled={assistantLoading || !assistantQuery.trim()}>
                  {assistantLoading ? 'Sending...' : 'Send'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'profile' && (
        <div className="mf-customer-results">
          <CustomerProfileSection />
        </div>
      )}

      <Modal
        open={Boolean(checkoutTarget)}
        onClose={() => setCheckoutTarget(null)}
        title={`Reserve / Order from ${checkoutTarget?.pharmacyName || 'Pharmacy'}`}
        description="Choose Store Pickup (Reserve) or Home Delivery with free delivery (Rs. 0.00 fee)."
      >
        {checkoutTarget && (
          <form onSubmit={handleConfirmCheckout} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
              Customer ID: <strong>{user?.uniqueId || 'Customer'}</strong> • Items:{' '}
              {checkoutTarget.items
                .map((it) => `${it.medicineName || it.medicine || 'Medicine'} × ${it.requestedQuantity || it.quantity || 1}`)
                .join(', ')}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <Button
                type="button"
                variant={checkoutForm.mode === 'pickup' ? 'primary' : 'secondary'}
                onClick={() => setCheckoutForm((prev) => ({ ...prev, mode: 'pickup' }))}
              >
                Store Pickup (Reserve)
              </Button>
              <Button
                type="button"
                variant={checkoutForm.mode === 'delivery' ? 'primary' : 'secondary'}
                onClick={() => setCheckoutForm((prev) => ({ ...prev, mode: 'delivery' }))}
              >
                Home Delivery (Order)
              </Button>
            </div>

            <Input
              label="Phone Number"
              value={checkoutForm.deliveryPhone}
              onChange={(e) => setCheckoutForm((prev) => ({ ...prev, deliveryPhone: e.target.value }))}
              placeholder="+91 98765 43210"
              required
            />

            {checkoutForm.mode === 'pickup' ? (
              <div
                style={{
                  padding: '10px',
                  borderRadius: 'var(--mf-radius-md)',
                  backgroundColor: 'var(--mf-surface-subtle)',
                  fontSize: 'var(--mf-text-xs)',
                }}
              >
                <strong>Store Pickup (24-Hour Hold):</strong> Visit the pharmacy counter and show your pickup code. Delivery Fee: <strong>Rs. 0.00 (Free)</strong> • Payment: <strong>Pay at Store</strong>.
              </div>
            ) : (
              <>
                <Input
                  label="Delivery Address (House/Flat, Street, Landmark)"
                  value={checkoutForm.deliveryAddress}
                  onChange={(e) => setCheckoutForm((prev) => ({ ...prev, deliveryAddress: e.target.value }))}
                  placeholder="e.g. No 12, Anna Nagar 2nd Ave, Near Tower"
                  required
                />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                  <Input
                    label="Pincode"
                    value={checkoutForm.deliveryPincode}
                    onChange={(e) => setCheckoutForm((prev) => ({ ...prev, deliveryPincode: e.target.value }))}
                    placeholder="600040"
                  />
                  <Select
                    label="Preferred Time"
                    value={checkoutForm.deliveryPreferredTime}
                    onChange={(e) =>
                      setCheckoutForm((prev) => ({ ...prev, deliveryPreferredTime: e.target.value }))
                    }
                    options={[
                      { value: 'Anytime', label: 'Anytime' },
                      { value: 'Morning (9 AM - 12 PM)', label: 'Morning (9 AM - 12 PM)' },
                      { value: 'Afternoon (12 PM - 4 PM)', label: 'Afternoon (12 PM - 4 PM)' },
                      { value: 'Evening (4 PM - 9 PM)', label: 'Evening (4 PM - 9 PM)' },
                    ]}
                  />
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 'var(--mf-text-xs)' }}>
                  <span>
                    GPS Pin: {checkoutForm.useGps ? `${coords.latitude.toFixed(4)}, ${coords.longitude.toFixed(4)}` : 'Not attached'}
                  </span>
                  <Button type="button" size="sm" variant="ghost" onClick={captureLocation} disabled={addressLoading}>
                    {addressLoading ? 'Fetching Address...' : 'Refresh GPS & Auto-Fill'}
                  </Button>
                </div>

                <Select
                  label="Payment Method (Delivery Fee: Rs. 0.00 Free)"
                  value={checkoutForm.paymentMethod}
                  onChange={(e) => setCheckoutForm((prev) => ({ ...prev, paymentMethod: e.target.value }))}
                  options={[
                    { value: 'cod', label: 'Cash on Delivery (COD)' },
                    { value: 'upi', label: 'Razorpay UPI (GPay / PhonePe / Paytm)' },
                    { value: 'card', label: 'Razorpay Credit / Debit Card' },
                    { value: 'net_banking', label: 'Razorpay Net Banking' },
                  ]}
                />
              </>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
              <Button type="button" variant="ghost" onClick={() => setCheckoutTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={checkoutSubmitting}>
                {checkoutSubmitting
                  ? 'Processing...'
                  : checkoutForm.mode === 'delivery'
                    ? ['upi', 'card', 'net_banking'].includes(checkoutForm.paymentMethod)
                      ? 'Proceed to Razorpay Pay'
                      : 'Place COD Order (Rs. 0 Fee)'
                    : 'Confirm Store Pickup'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <RazorpayCheckoutModal
        open={razorpayOpen}
        onClose={() => setRazorpayOpen(false)}
        amount={checkoutTarget?.totalAmount || 0}
        pharmacyName={checkoutTarget?.pharmacyName || 'MediFind Pharmacy'}
        customerPhone={checkoutForm.deliveryPhone}
        initialMethod={checkoutForm.paymentMethod}
        onSuccess={({ paymentMethod, paymentId }) => {
          submitCheckoutOrder(paymentMethod, paymentId);
        }}
      />

      <ReceiptModal
        open={receiptOpen}
        onClose={() => setReceiptOpen(false)}
        invoice={receiptData}
        loading={receiptLoading}
      />

      <Drawer
        open={filterDrawerOpen}
        onClose={() => setFilterDrawerOpen(false)}
        title="Distance Filter"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Select
            label="Filter by kilometer"
            value={maxDistanceKm}
            onChange={(e) => setMaxDistanceKm(e.target.value)}
            options={[
              { value: 'all', label: 'All distances' },
              { value: '10', label: 'Within 10 kilometer' },
              { value: '50', label: 'Within 50 kilometer' },
              { value: '100', label: 'Within 100 kilometer' },
              { value: 'gt100', label: 'More than 100 kilometer' },
            ]}
          />
          <div style={{ display: 'flex', gap: '8px' }}>
            <Button
              variant="secondary"
              onClick={() => {
                setMaxDistanceKm('all');
                setFilterDrawerOpen(false);
              }}
            >
              Reset
            </Button>
            <Button
              variant="primary"
              style={{ flex: 1 }}
              onClick={() => setFilterDrawerOpen(false)}
            >
              Apply filter
            </Button>
          </div>
        </div>
      </Drawer>

      <Modal
        open={scanModalOpen}
        onClose={() => setScanModalOpen(false)}
        title="Upload Prescription"
        description="Upload a doctor's prescription photo to extract medicines."
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div
            role="note"
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: 'var(--mf-radius-md)',
              backgroundColor: 'var(--mf-warning-bg)',
              color: 'var(--mf-warning-text)',
              fontSize: 'var(--mf-text-xs)',
            }}
          >
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>
              <strong>Disclaimer:</strong> Extraction can be wrong — always confirm with the pharmacist.
            </span>
          </div>

          <FileUpload
            label="Prescription photo"
            accept="image/*"
            helperText="PNG or JPG photo up to 5 MB"
            onFileSelect={async (file) => {
              if (!file) return;
              if (!token) {
                addToast({
                  title: 'Sign in required',
                  description: 'Please sign in as a customer to scan and store prescriptions securely.',
                  variant: 'warning',
                });
                return;
              }
              setScanningRx(true);
              try {
                const body = new FormData();
                body.append('prescriptionImage', file);
                const res = await fetch(`${API_BASE_URL}/api/prescriptions/scan`, {
                  method: 'POST',
                  credentials: 'include',
                  headers: token && token !== 'cookie-session' ? { Authorization: `Bearer ${token}` } : undefined,
                  body,
                });
                const data = await res.json();
                if (!res.ok) {
                  throw new Error(data.error || 'Prescription scan failed');
                }
                setRxItems(data.items || []);
                setRxMeta({
                  method: data.extractionMethod,
                  retentionDays: data.retentionDays,
                  rawText: data.rawText || '',
                  warnings: Array.isArray(data.warnings) ? data.warnings : [],
                });
                setActivePrescriptionId(data.prescriptionId);
                addToast({
                  title: 'Prescription scanned',
                  description: `Extracted ${data.items?.length || 0} item(s). Review and edit before searching.`,
                  variant: 'success',
                });
              } catch (err) {
                addToast({
                  title: 'Scan failed',
                  description: err.message,
                  variant: 'error',
                });
              } finally {
                setScanningRx(false);
              }
            }}
          />

          {scanningRx && (
            <div style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
              Extracting medicines from prescription...
            </div>
          )}

          {rxMeta && (
            <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
              Method:{' '}
              {rxMeta.method === 'gemini_vision'
                ? 'Gemini Vision AI'
                : rxMeta.method === 'openrouter_vision'
                  ? 'OpenRouter Vision AI'
                  : 'Tesseract OCR + Fuzzy Match'}{' '}
              • Retained for {rxMeta.retentionDays} days
              {rxMeta.warnings?.length > 0 && (
                <div style={{ color: 'var(--mf-warning-text)', marginTop: '4px' }}>
                  AI fallback reason: {rxMeta.warnings.join(' | ')}
                </div>
              )}
            </div>
          )}

          {(rxMeta || rxItems.length > 0) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 'var(--mf-text-sm)' }}>Editable Extracted Medicines</strong>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  leftIcon={<Plus size={14} />}
                  onClick={() =>
                    setRxItems((prev) => [
                      ...prev,
                      {
                        name: '',
                        strength: '',
                        dosage: '',
                        quantity: 1,
                        confidence: 1,
                        lowConfidence: false,
                        requiresPrescription: false,
                        isManual: true,
                      },
                    ])
                  }
                >
                  Add item
                </Button>
              </div>

              {rxItems.length === 0 && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 'var(--mf-radius-md)',
                    border: '1px solid var(--mf-border)',
                    fontSize: 'var(--mf-text-xs)',
                    color: 'var(--mf-text-muted)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                  }}
                >
                  <span>
                    No medicines could be automatically extracted (handwritten prescriptions work best with{' '}
                    <code>GEMINI_API_KEY</code> or <code>OPENROUTER_API_KEY</code> enabled). Click{' '}
                    <strong>Add item</strong> above to enter medicines manually.
                  </span>
                  {rxMeta?.rawText && (
                    <span style={{ whiteSpace: 'pre-wrap', opacity: 0.85 }}>
                      OCR text: {rxMeta.rawText}
                    </span>
                  )}
                </div>
              )}

              {rxItems.map((item, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    padding: '12px',
                    borderRadius: 'var(--mf-radius-md)',
                    border: '1px solid var(--mf-border)',
                  }}
                >
                  {(item.lowConfidence || item.requiresPrescription) && (
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                      {item.lowConfidence && (
                        <Badge variant="rejected" showIcon={false}>
                          Low confidence — please verify
                        </Badge>
                      )}
                      {item.requiresPrescription && (
                        <Badge variant="pending" showIcon={false}>
                          Rx required at pickup
                        </Badge>
                      )}
                    </div>
                  )}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-end',
                      justifyContent: 'space-between',
                      gap: '12px',
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {item.isManual ? (
                        <Input
                          label="Medicine"
                          placeholder="Enter medicine name"
                          value={item.name}
                          onChange={(e) =>
                            setRxItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                            )
                          }
                        />
                      ) : (
                        <div style={{ paddingBottom: '6px' }}>
                          <div
                            style={{
                              fontSize: 'var(--mf-text-xs)',
                              color: 'var(--mf-text-muted)',
                              marginBottom: '2px',
                            }}
                          >
                            Medicine
                          </div>
                          <div
                            style={{
                              fontSize: 'var(--mf-text-sm)',
                              fontWeight: 600,
                              color: 'var(--mf-text)',
                              wordBreak: 'break-word',
                            }}
                          >
                            {item.name}
                          </div>
                        </div>
                      )}
                    </div>
                    <div style={{ width: '84px', flexShrink: 0 }}>
                      <Input
                        label="Qty"
                        type="number"
                        min={1}
                        value={item.quantity}
                        onChange={(e) =>
                          setRxItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, quantity: Math.max(1, Number.parseInt(e.target.value, 10) || 1) }
                                : row
                            )
                          )
                        }
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`Remove extracted item ${idx + 1}`}
                      onClick={() => setRxItems((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 size={15} />
                    </Button>
                  </div>
                </div>
              ))}

              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  const confirmed = rxItems
                    .map((item) => ({
                      name: item.name.trim(),
                      quantity: Math.max(1, Number.parseInt(item.quantity, 10) || 1),
                    }))
                    .filter((item) => item.name.length > 0);
                  if (confirmed.length === 0) return;
                  setMedicineList(confirmed);
                  setScanModalOpen(false);
                  runMultiSearch(confirmed, sortBy);
                  if (activePrescriptionId) {
                    addToast({
                      title: 'Searching with prescription',
                      description: `Prescription #${activePrescriptionId} linked for Rx-only items.`,
                      variant: 'info',
                    });
                  }
                }}
              >
                Find these medicines
              </Button>
            </div>
          )}
        </div>
      </Modal>

      <Drawer
        open={reminderDrawerOpen}
        onClose={() => {
          setReminderDrawerOpen(false);
          setEditingReminderId(null);
        }}
        title={`Saved Reminders (${reminders.length})`}
        side="right"
      >
        {reminders.length === 0 ? (
          <EmptyState
            icon={<CalendarClock size={22} />}
            title="No reminders saved"
            description="Add a medicine reminder from the Reminders tab to see and manage it here."
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {reminders.map((rem) => {
              const isEditing = editingReminderId === rem.id;
              return (
                <div
                  key={rem.id}
                  style={{
                    padding: '12px',
                    borderRadius: 'var(--mf-radius-md)',
                    border: '1px solid var(--mf-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    fontSize: 'var(--mf-text-xs)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 'var(--mf-text-sm)' }}>{rem.medicine_name}</div>
                      <div style={{ color: 'var(--mf-text-muted)', marginTop: '2px' }}>
                        {rem.dosage} • <strong>{rem.reminder_time}</strong> • {rem.days_remaining} days left
                      </div>
                      <div style={{ color: 'var(--mf-text-muted)', marginTop: '2px' }}>
                        {rem.acknowledged_at
                          ? 'Taken today ✓'
                          : rem.notify_email === false
                            ? 'In-app reminder active'
                            : 'Email & in-app active ✓'}
                      </div>
                    </div>
                    <Badge variant={rem.is_active ? 'verified' : 'pending'}>
                      {rem.is_active ? 'Active' : 'Completed'}
                    </Badge>
                  </div>

                  {isEditing ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <input
                        type="time"
                        value={editingReminderTime}
                        onChange={(e) => setEditingReminderTime(e.target.value)}
                        style={{
                          padding: '6px 8px',
                          borderRadius: 'var(--mf-radius-sm, 6px)',
                          border: '1px solid var(--mf-border)',
                          fontSize: 'var(--mf-text-xs)',
                        }}
                      />
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={async () => {
                          if (!editingReminderTime) return;
                          const r = await apiFetch(`${API_BASE_URL}/api/customer/reminders/${rem.id}`, {
                            method: 'PATCH',
                            headers: {
                              'Content-Type': 'application/json',
                              Authorization: `Bearer ${token}`,
                            },
                            body: JSON.stringify({ reminderTime: editingReminderTime }),
                          });
                          if (r.ok) {
                            addToast({
                              title: 'Reminder time updated',
                              description: `${rem.medicine_name} updated to ${editingReminderTime}.`,
                              variant: 'success',
                            });
                            setEditingReminderId(null);
                            loadCustomerData();
                          }
                        }}
                      >
                        Save
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingReminderId(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditingReminderId(rem.id);
                          setEditingReminderTime(rem.reminder_time || '09:00');
                        }}
                      >
                        Change Time
                      </Button>
                      {!rem.acknowledged_at && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            await apiFetch(`${API_BASE_URL}/api/customer/reminders/${rem.id}/acknowledge`, {
                              method: 'POST',
                              headers: { Authorization: `Bearer ${token}` },
                            });
                            addToast({ title: 'Reminder marked as taken', variant: 'success' });
                            loadCustomerData();
                          }}
                        >
                          Mark Taken
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete ${rem.medicine_name}`}
                        onClick={async () => {
                          const r = await apiFetch(`${API_BASE_URL}/api/customer/reminders/${rem.id}`, {
                            method: 'DELETE',
                            headers: { Authorization: `Bearer ${token}` },
                          });
                          if (r.ok) {
                            addToast({ title: 'Reminder deleted', variant: 'info' });
                            loadCustomerData();
                          }
                        }}
                      >
                        <Trash2 size={14} />
                        <span>Delete</span>
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Drawer>
    </CustomerLayout>
  );
}
