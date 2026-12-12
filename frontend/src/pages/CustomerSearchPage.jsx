import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Bot,
  CalendarClock,
  Camera,
  Pill,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { CustomerLayout } from '../components/layout/CustomerLayout';
import {
  Badge,
  Button,
  CameraCapture,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Chip,
  Drawer,
  EmptyState,
  Input,
  MapCard,
  Modal,
  Select,
} from '../components/ui';
import { useToast } from '../context/ToastContext';

const SAMPLE_PHARMACIES = [
  {
    id: 'ph-1',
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

export function CustomerSearchPage() {
  const { addToast } = useToast();
  const [activeTab, setActiveTab] = useState('search');
  const [query, setQuery] = useState('');
  const [selectedFilters, setSelectedFilters] = useState(['Verified']);
  const [filterDrawerOpen, setFilterDrawerOpen] = useState(false);
  const [scanModalOpen, setScanModalOpen] = useState(false);

  const toggleFilter = (label) => {
    setSelectedFilters((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const filteredPharmacies = SAMPLE_PHARMACIES.filter(
    (p) =>
      !query.trim() ||
      p.medicine.toLowerCase().includes(query.toLowerCase()) ||
      p.pharmacyName.toLowerCase().includes(query.toLowerCase())
  );

  return (
    <CustomerLayout activeTab={activeTab} onTabChange={setActiveTab}>
      {activeTab === 'search' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <Card>
            <CardHeader>
              <div>
                <CardTitle as="h1" style={{ fontSize: 'var(--mf-text-2xl)' }}>
                  Find medicines nearby
                </CardTitle>
                <CardDescription>
                  Search by brand, generic compound, or misspelt name across verified pharmacies.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: '220px' }}>
                    <Input
                      label="Medicine search"
                      placeholder="Try Dolo 650, Paracetamol, or Amoxycilin"
                      leftIcon={<Search size={16} />}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px' }}>
                    <Button
                      variant="secondary"
                      leftIcon={<Camera size={16} />}
                      onClick={() => setScanModalOpen(true)}
                    >
                      Scan Rx
                    </Button>
                    <Button
                      variant="ghost"
                      leftIcon={<SlidersHorizontal size={16} />}
                      onClick={() => setFilterDrawerOpen(true)}
                    >
                      Filters
                    </Button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {['Verified', 'Open Now', 'Under 3 km', 'Generic Available'].map((chip) => (
                    <Chip
                      key={chip}
                      touch
                      selected={selectedFilters.includes(chip)}
                      onClick={() => toggleFilter(chip)}
                    >
                      {chip}
                    </Chip>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {filteredPharmacies.length === 0 ? (
            <EmptyState
              title="No matching pharmacies"
              description="Clear your filter or search for a generic compound name."
              action={
                <Button variant="secondary" onClick={() => setQuery('')}>
                  Reset search
                </Button>
              }
            />
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                gap: '16px',
              }}
            >
              {filteredPharmacies.map((ph) => (
                <div key={ph.id} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <MapCard
                    pharmacyName={ph.pharmacyName}
                    address={ph.address}
                    distanceKm={ph.distanceKm}
                    etaMinutes={ph.etaMinutes}
                    coordinates={ph.coordinates}
                    verified={ph.verified}
                    openNow={ph.openNow}
                    onDirections={() =>
                      addToast({
                        title: 'Route preview',
                        description: `${ph.pharmacyName} is ${ph.distanceKm} km away.`,
                        variant: 'info',
                      })
                    }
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
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 'var(--mf-text-sm)' }}>
                          {ph.medicine}
                        </div>
                        <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                          {ph.stock} units available • {ph.price}
                        </div>
                      </div>
                      {ph.stock < 10 && <Badge variant="low-stock" />}
                    </div>
                    <div style={{ marginTop: '12px' }}>
                      <Button
                        variant="primary"
                        fullWidth
                        onClick={() =>
                          addToast({
                            title: '24-hour reservation held',
                            description: `Reserved at ${ph.pharmacyName}.`,
                            variant: 'success',
                          })
                        }
                      >
                        Reserve for 24 hours
                      </Button>
                    </div>
                  </Card>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'reservations' && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Active Reservations</CardTitle>
              <CardDescription>Your 24-hour pharmacy holds appear here.</CardDescription>
            </div>
            <Badge variant="pending">1 Active</Badge>
          </CardHeader>
          <CardContent>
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
                  <div style={{ fontWeight: 600 }}>Paracetamol 500mg — Apollo Care Pharmacy</div>
                  <div style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                    Code: MF-2041 • Expires in 22h 40m
                  </div>
                </div>
              </div>
              <Badge variant="verified">Held</Badge>
            </div>
          </CardContent>
        </Card>
      )}

      {activeTab === 'assistant' && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>MediFind AI Assistant</CardTitle>
              <CardDescription>
                Decision-support guidance for medicine availability and generic equivalents.
              </CardDescription>
            </div>
            <Bot size={20} style={{ color: 'var(--mf-primary-text)' }} />
          </CardHeader>
          <CardContent>
            <div
              role="note"
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '12px 14px',
                borderRadius: 'var(--mf-radius-md)',
                backgroundColor: 'var(--mf-info-bg)',
                color: 'var(--mf-info-text)',
                border: '1px solid var(--mf-info-border)',
                fontSize: 'var(--mf-text-xs)',
                marginBottom: '16px',
              }}
            >
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>
                Medical Disclaimer: MediFind AI supports decisions only and never replaces a licensed pharmacist or doctor.
              </span>
            </div>
            <Input
              label="Ask about a medicine or alternative"
              placeholder="e.g., What is the generic name for Crocin?"
              leftIcon={<Pill size={16} />}
            />
          </CardContent>
        </Card>
      )}

      {activeTab === 'profile' && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Patient Profile</CardTitle>
              <CardDescription>Switch workspaces or manage your account.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
              <Link to="/login" className="mf-btn mf-btn--primary">
                Sign in / Switch account
              </Link>
              <Link to="/owner" className="mf-btn mf-btn--secondary">
                Owner Dashboard
              </Link>
              <Link to="/supplier" className="mf-btn mf-btn--secondary">
                Supplier Dashboard
              </Link>
              <Link to="/admin" className="mf-btn mf-btn--secondary">
                Admin Dashboard
              </Link>
            </div>
          </CardContent>
        </Card>
      )}

      <Drawer
        open={filterDrawerOpen}
        onClose={() => setFilterDrawerOpen(false)}
        title="Search Filters"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Select
            label="Search radius"
            defaultValue="5"
            options={[
              { value: '2', label: 'Within 2 km' },
              { value: '5', label: 'Within 5 km' },
              { value: '10', label: 'Within 10 km' },
            ]}
          />
          <Button variant="primary" onClick={() => setFilterDrawerOpen(false)}>
            Apply filters
          </Button>
        </div>
      </Drawer>

      <Modal
        open={scanModalOpen}
        onClose={() => setScanModalOpen(false)}
        title="Scan Prescription"
        description="Capture or upload a clear photo of your prescription."
      >
        <CameraCapture
          label="Prescription camera"
          onCapture={() => {
            setScanModalOpen(false);
            addToast({
              title: 'Prescription captured',
              description: 'Ready for medicine extraction once backend is connected.',
              variant: 'info',
            });
          }}
        />
      </Modal>
    </CustomerLayout>
  );
}
