import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Building2,
  CheckCircle2,
  HeartPulse,
  Package,
  Pill,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Button,
  CameraCapture,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Chip,
  Drawer,
  EmptyState,
  FileUpload,
  Input,
  MapCard,
  Modal,
  NotificationBell,
  Select,
  SkeletonCard,
  Stepper,
  Table,
  Tabs,
  ThemeToggle,
} from '../components/ui';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';

const COLOR_SWATCHES = [
  { name: 'Primary Teal', hex: '#0F766E', varName: '--mf-primary' },
  { name: 'Primary Hover', hex: '#0B5D57', varName: '--mf-primary-hover' },
  { name: 'Soft Tint', hex: '#E6F4F1', varName: '--mf-primary-tint' },
  { name: 'Background', hex: '#F4F7F6', varName: '--mf-bg' },
  { name: 'Surface', hex: '#FFFFFF', varName: '--mf-surface' },
  { name: 'Border', hex: '#DCE6E2', varName: '--mf-border' },
  { name: 'Text Dark', hex: '#12302B', varName: '--mf-text' },
  { name: 'Muted Text', hex: '#4B635E', varName: '--mf-text-muted' },
];

const TABLE_COLUMNS = [
  { key: 'medicine', label: 'Medicine', sortable: true },
  { key: 'batch', label: 'Batch No.', sortable: true },
  { key: 'stock', label: 'Units', sortable: true },
  {
    key: 'status',
    label: 'Status',
    sortable: false,
    render: (row) => <Badge variant={row.status} />,
  },
];

const TABLE_DATA = [
  { id: 1, medicine: 'Paracetamol 500mg', batch: 'B-9041', stock: 140, status: 'verified' },
  { id: 2, medicine: 'Amoxicillin 250mg', batch: 'B-8812', stock: 8, status: 'low-stock' },
  { id: 3, medicine: 'Metformin 500mg', batch: 'B-7710', stock: 34, status: 'near-expiry' },
  { id: 4, medicine: 'Azithromycin 500mg', batch: 'B-9102', stock: 0, status: 'rejected' },
];

export function DesignSystemPage() {
  const { theme, userKey, setUserKey } = useTheme();
  const { addToast } = useToast();

  const [selectedChips, setSelectedChips] = useState(['24h Open', 'Verified']);
  const [modalOpen, setModalOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [step, setStep] = useState(1);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [notifications, setNotifications] = useState([
    { id: 'n1', title: 'Amoxicillin stock fell below 10 units', time: 'Just now', read: false },
    { id: 'n2', title: 'Pharmacy licence verified by Admin', time: '2h ago', read: true },
  ]);

  const toggleChip = (label) => {
    setSelectedChips((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const triggerLoading = () => {
    setLoadingDemo(true);
    window.setTimeout(() => setLoadingDemo(false), 1400);
  };

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--mf-bg)' }}>
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 'var(--mf-z-sticky)',
          backgroundColor: 'var(--mf-surface)',
          borderBottom: '1px solid var(--mf-border)',
          padding: '12px 24px',
        }}
      >
        <div
          style={{
            maxWidth: '1240px',
            margin: '0 auto',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '10px',
                backgroundColor: 'var(--mf-primary)',
                color: '#ffffff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
              aria-hidden="true"
            >
              <HeartPulse size={20} />
            </span>
            <div>
              <strong style={{ fontSize: 'var(--mf-text-lg)' }}>MediFind Design System</strong>
              <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                Healthcare UI Kit • Light & Dark ({theme}) • Per-user theme: {userKey}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            <Link to="/" className="mf-btn mf-btn--ghost mf-btn--sm">
              Customer Search
            </Link>
            <Link to="/owner" className="mf-btn mf-btn--ghost mf-btn--sm">
              Owner
            </Link>
            <Link to="/supplier" className="mf-btn mf-btn--ghost mf-btn--sm">
              Supplier
            </Link>
            <Link to="/admin" className="mf-btn mf-btn--ghost mf-btn--sm">
              Admin
            </Link>
            <Link to="/login" className="mf-btn mf-btn--secondary mf-btn--sm">
              Login
            </Link>
            <NotificationBell
              notifications={notifications}
              onMarkAllRead={() =>
                setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
              }
            />
            <ThemeToggle showLabel />
          </div>
        </div>
      </header>

      <main
        className="mf-page-enter"
        style={{
          maxWidth: '1240px',
          margin: '0 auto',
          padding: '32px 24px 64px',
          display: 'flex',
          flexDirection: 'column',
          gap: '32px',
        }}
      >
        {/* 1. Colours & Per-User Dark Mode */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>1. Colour Palette & Per-User Theme</CardTitle>
              <CardDescription>
                Calm clinical teal, soft neutral surfaces, and accessible contrast in both light and dark modes.
              </CardDescription>
            </div>
            <div style={{ width: '220px' }}>
              <Select
                label="Remember theme for user"
                value={userKey}
                onChange={(e) => setUserKey(e.target.value)}
                options={[
                  { value: 'guest', label: 'Guest (default)' },
                  { value: 'customer-anand', label: 'Customer: Anand' },
                  { value: 'owner-kavitha', label: 'Owner: Dr. Kavitha' },
                  { value: 'admin-meera', label: 'Admin: Meera' },
                ]}
              />
            </div>
          </CardHeader>
          <CardContent>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                gap: '16px',
              }}
            >
              {COLOR_SWATCHES.map((c) => (
                <div
                  key={c.name}
                  style={{
                    border: '1px solid var(--mf-border)',
                    borderRadius: 'var(--mf-radius-md)',
                    overflow: 'hidden',
                    backgroundColor: 'var(--mf-surface)',
                  }}
                >
                  <div
                    style={{
                      height: '56px',
                      backgroundColor: `var(${c.varName})`,
                      borderBottom: '1px solid var(--mf-border)',
                    }}
                  />
                  <div style={{ padding: '10px 12px' }}>
                    <div style={{ fontSize: 'var(--mf-text-sm)', fontWeight: 600 }}>{c.name}</div>
                    <div
                      style={{
                        fontSize: 'var(--mf-text-xs)',
                        color: 'var(--mf-text-muted)',
                        fontFamily: 'var(--mf-font-mono)',
                      }}
                    >
                      {c.hex}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* 2. Typography & Tamil Support */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>2. Typography (Inter + Noto Sans Tamil)</CardTitle>
              <CardDescription>
                Clear scale for headings, body copy, and bilingual Tamil medicine labels.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <h1>Heading 1 — 30px / 1.25 SemiBold</h1>
              <h2>Heading 2 — 24px / 1.25 SemiBold</h2>
              <h3>Heading 3 — 20px / 1.25 SemiBold</h3>
              <p>
                Body (16px) — MediFind helps patients locate verified nearby pharmacies with real-time medicine stock and 24-hour reservations.
              </p>
              <p lang="ta" style={{ fontSize: 'var(--mf-text-base)' }}>
                Tamil (Noto Sans Tamil) — அருகிலுள்ள அங்கீகரிக்கப்பட்ட மருந்தகங்களில் பாராசிட்டமால் 500mg கையிருப்பை உடனே சரிபார்க்கவும்.
              </p>
              <p style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                Small label (12px) — Decision support only. Always consult a licensed pharmacist or doctor.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* 3. Buttons, Badges & Chips */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>3. Buttons, Badges & Chips</CardTitle>
              <CardDescription>
                Consistent 44px touch targets, Lucide icons only, and accessible semantic status badges.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', alignItems: 'center' }}>
                <Button variant="primary" leftIcon={<Search size={16} />}>
                  Primary
                </Button>
                <Button variant="secondary" leftIcon={<Building2 size={16} />}>
                  Secondary
                </Button>
                <Button variant="ghost" rightIcon={<ArrowRight size={16} />}>
                  Ghost
                </Button>
                <Button variant="danger">Danger</Button>
                <Button variant="primary" loading={loadingDemo} onClick={triggerLoading}>
                  {loadingDemo ? 'Checking stock' : 'Test loading state'}
                </Button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                <Badge variant="verified" />
                <Badge variant="pending" />
                <Badge variant="rejected" />
                <Badge variant="low-stock" />
                <Badge variant="near-expiry" />
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                {['24h Open', 'Verified', 'Generic Match', 'Under 3 km'].map((label) => (
                  <Chip
                    key={label}
                    touch
                    selected={selectedChips.includes(label)}
                    onClick={() => toggleChip(label)}
                    onRemove={
                      selectedChips.includes(label) ? () => toggleChip(label) : undefined
                    }
                  >
                    {label}
                  </Chip>
                ))}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 4. Inputs, Selects, Tabs & Stepper */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '24px',
          }}
        >
          <Card>
            <CardHeader>
              <div>
                <CardTitle>4. Form Controls</CardTitle>
                <CardDescription>Every input has an explicit label, helper, and error state.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <Input
                  label="Medicine name"
                  placeholder="e.g., Dolo 650 or Paracetamol"
                  leftIcon={<Pill size={16} />}
                  helperText="Supports brand, generic, or misspelt names"
                  required
                />
                <Input
                  label="Licence number"
                  defaultValue="TN-CHN-202"
                  error="Licence number must be at least 10 characters"
                />
                <Select
                  label="Account role"
                  defaultValue="customer"
                  options={[
                    { value: 'customer', label: 'Customer' },
                    { value: 'owner', label: 'Pharmacy Owner' },
                    { value: 'supplier', label: 'Supplier' },
                    { value: 'admin', label: 'Admin' },
                  ]}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>5. Stepper & Tabs</CardTitle>
                <CardDescription>Keyboard-navigable tabs and multi-step pharmacy verification flow.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <Stepper
                currentStep={step}
                steps={[
                  { label: 'Licence' },
                  { label: 'Shop Photo' },
                  { label: 'GPS Pin' },
                  { label: 'Verified' },
                ]}
              />
              <div style={{ display: 'flex', gap: '8px', margin: '12px 0 20px' }}>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={step === 0}
                  onClick={() => setStep((s) => Math.max(0, s - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={step === 3}
                  onClick={() => setStep((s) => Math.min(3, s + 1))}
                >
                  Next step
                </Button>
              </div>

              <Tabs
                tabs={[
                  {
                    id: 'overview',
                    label: 'Overview',
                    icon: <Activity size={15} />,
                    content: (
                      <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                        Use ArrowLeft and ArrowRight keys to navigate between tabs cleanly.
                      </p>
                    ),
                  },
                  {
                    id: 'batches',
                    label: 'Batches',
                    icon: <Package size={15} />,
                    content: (
                      <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                        Batch expiry tracking highlights near-expiry stock 60 days ahead.
                      </p>
                    ),
                  },
                  {
                    id: 'ai',
                    label: 'AI Insights',
                    icon: <Sparkles size={15} />,
                    content: (
                      <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
                        7-day demand forecast with decision-support medical disclaimer.
                      </p>
                    ),
                  },
                ]}
              />
            </CardContent>
          </Card>
        </div>

        {/* 5. Sortable Table */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>6. Sortable Inventory Table</CardTitle>
              <CardDescription>Click any sortable column header to cycle ascending/descending order.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Table
              caption="Sample pharmacy inventory"
              columns={TABLE_COLUMNS}
              data={TABLE_DATA}
              initialSort={{ key: 'stock', direction: 'asc' }}
            />
          </CardContent>
        </Card>

        {/* 6. File Upload, Camera Capture & Map Card */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: '24px',
          }}
        >
          <Card>
            <CardHeader>
              <div>
                <CardTitle>7. File Upload with Preview</CardTitle>
                <CardDescription>Drag-and-drop or browse licence & prescription files.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <FileUpload label="Pharmacy licence document" />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle>8. Camera Capture</CardTitle>
                <CardDescription>Live camera stream with graceful device upload fallback.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <CameraCapture label="Prescription or storefront photo" />
            </CardContent>
          </Card>

          <MapCard
            pharmacyName="Apollo Care Pharmacy"
            address="42 Cathedral Road, Gopalapuram, Chennai"
            distanceKm={1.4}
            etaMinutes={6}
            coordinates="13.0498° N, 80.2565° E"
            verified
            openNow
            onDirections={() =>
              addToast({
                title: 'Directions ready',
                description: 'Opening route to Apollo Care Pharmacy (1.4 km).',
                variant: 'info',
              })
            }
          />
        </div>

        {/* 7. Overlays, Skeletons & Empty State */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: '24px',
          }}
        >
          <Card>
            <CardHeader>
              <div>
                <CardTitle>9. Modal, Drawer & Toasts</CardTitle>
                <CardDescription>Accessible dialogs with Escape key & backdrop dismissal.</CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                <Button variant="primary" onClick={() => setModalOpen(true)}>
                  Open Modal
                </Button>
                <Button variant="secondary" onClick={() => setDrawerOpen(true)}>
                  Open Drawer
                </Button>
                <Button
                  variant="ghost"
                  leftIcon={<CheckCircle2 size={16} />}
                  onClick={() =>
                    addToast({
                      title: 'Reservation confirmed',
                      description: 'Held for 24 hours at Apollo Care Pharmacy.',
                      variant: 'success',
                    })
                  }
                >
                  Trigger Toast
                </Button>
              </div>
            </CardContent>
            <CardFooter>
              <span style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                150–250ms transitions • Reduced-motion safe
              </span>
            </CardFooter>
          </Card>

          <SkeletonCard />

          <EmptyState
            title="No matching medicines nearby"
            description="Try searching by generic compound name or expanding your distance radius."
            action={
              <Button variant="primary" size="sm" leftIcon={<Plus size={15} />}>
                Expand radius to 10 km
              </Button>
            }
          />
        </div>
      </main>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Confirm 24-Hour Reservation"
        description="Your medicine will be held at the pharmacy counter for 24 hours."
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setModalOpen(false);
                addToast({
                  title: 'Reserved successfully',
                  description: 'Paracetamol 500mg (1 strip) held for 24 hours.',
                  variant: 'success',
                });
              }}
            >
              Confirm hold
            </Button>
          </>
        }
      >
        <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
          Show your reservation code at Apollo Care Pharmacy before pickup expires.
        </p>
      </Modal>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Filter Pharmacies"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Select
            label="Maximum distance"
            defaultValue="5"
            options={[
              { value: '2', label: 'Within 2 km' },
              { value: '5', label: 'Within 5 km' },
              { value: '10', label: 'Within 10 km' },
            ]}
          />
          <Select
            label="Sort order"
            defaultValue="distance"
            options={[
              { value: 'distance', label: 'Nearest first' },
              { value: 'stock', label: 'Highest stock' },
            ]}
          />
          <Button variant="primary" onClick={() => setDrawerOpen(false)}>
            Apply filters
          </Button>
        </div>
      </Drawer>
    </div>
  );
}
