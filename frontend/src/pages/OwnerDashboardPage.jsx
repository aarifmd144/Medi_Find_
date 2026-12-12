import { useState } from 'react';
import {
  Boxes,
  ClipboardList,
  LayoutDashboard,
  Plus,
  TrendingUp,
  Truck,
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
  Input,
  Modal,
  Select,
  Table,
} from '../components/ui';
import { useToast } from '../context/ToastContext';

const OWNER_NAV = [
  { label: 'Overview', to: '/owner', icon: LayoutDashboard },
  { label: 'Inventory & Batches', to: '/owner#stock', icon: Boxes },
  { label: 'Reservations', to: '/owner#reservations', icon: ClipboardList },
  { label: 'Supplier Orders', to: '/supplier', icon: Truck },
];

const STOCK_ROWS = [
  { id: 1, medicine: 'Paracetamol 500mg', batch: 'B-9041', expiry: '2027-08-01', units: 140, status: 'verified' },
  { id: 2, medicine: 'Amoxicillin 250mg', batch: 'B-8812', expiry: '2027-03-15', units: 8, status: 'low-stock' },
  { id: 3, medicine: 'Metformin 500mg', batch: 'B-7710', expiry: '2027-01-20', units: 28, status: 'near-expiry' },
];

export function OwnerDashboardPage() {
  const { addToast } = useToast();
  const [search, setSearch] = useState('');
  const [restockOpen, setRestockOpen] = useState(false);

  const filteredRows = STOCK_ROWS.filter(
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

  return (
    <DashboardLayout
      roleLabel="Pharmacy Owner"
      userName="Dr. Kavitha"
      navItems={OWNER_NAV}
      searchValue={search}
      onSearchChange={setSearch}
      notifications={[
        { id: 'o1', title: 'Amoxicillin 250mg has 8 units left', time: '10m ago', read: false },
        { id: 'o2', title: 'New 24h reservation #MF-2041', time: '35m ago', read: false },
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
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
              Monitor batch inventory, low-stock alerts, and 7-day demand forecasts.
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
              248
            </div>
          </Card>
          <Card compact>
            <CardDescription>Low-Stock Alerts</CardDescription>
            <div style={{ fontSize: 'var(--mf-text-2xl)', fontWeight: 700, marginTop: '4px', color: 'var(--mf-warning-text)' }}>
              6
            </div>
          </Card>
          <Card compact>
            <CardDescription>24h Active Holds</CardDescription>
            <div style={{ fontSize: 'var(--mf-text-2xl)', fontWeight: 700, marginTop: '4px' }}>
              14
            </div>
          </Card>
          <Card compact>
            <CardDescription>7-Day Forecast</CardDescription>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px', fontSize: 'var(--mf-text-lg)', fontWeight: 600 }}>
              <TrendingUp size={18} style={{ color: 'var(--mf-primary-text)' }} />
              <span>+18% demand</span>
            </div>
          </Card>
        </div>

        <Card>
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
      </div>

      <Modal
        open={restockOpen}
        onClose={() => setRestockOpen(false)}
        title="Order Stock from Supplier"
        description="Submit a restock request to a verified supplier."
        footer={
          <>
            <Button variant="ghost" onClick={() => setRestockOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setRestockOpen(false);
                addToast({
                  title: 'Supplier order queued',
                  description: 'Restock order sent to MedSupply Chennai.',
                  variant: 'success',
                });
              }}
            >
              Send order
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <Select
            label="Medicine"
            defaultValue="amoxicillin"
            options={[
              { value: 'amoxicillin', label: 'Amoxicillin 250mg' },
              { value: 'metformin', label: 'Metformin 500mg' },
            ]}
          />
          <Input label="Quantity (strips)" type="number" defaultValue="50" />
        </div>
      </Modal>
    </DashboardLayout>
  );
}
