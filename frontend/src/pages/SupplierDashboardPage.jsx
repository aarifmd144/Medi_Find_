import { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  LayoutDashboard,
  PackageCheck,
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
  Table,
} from '../components/ui';
import { useToast } from '../context/ToastContext';

const SUPPLIER_NAV = [
  { label: 'Overview', to: '/supplier', icon: LayoutDashboard },
  { label: 'Incoming Orders', to: '/supplier#orders', icon: ClipboardCheck },
  { label: 'Dispatches', to: '/supplier#dispatches', icon: Truck },
];

const ORDER_ROWS = [
  { id: 'ORD-501', pharmacy: 'Apollo Care Pharmacy', item: 'Amoxicillin 250mg', qty: 60, status: 'pending' },
  { id: 'ORD-498', pharmacy: 'MedPlus Health Hub', item: 'Paracetamol 500mg', qty: 120, status: 'verified' },
];

export function SupplierDashboardPage() {
  const { addToast } = useToast();
  const [search, setSearch] = useState('');

  const filteredOrders = ORDER_ROWS.filter(
    (o) =>
      !search ||
      o.pharmacy.toLowerCase().includes(search.toLowerCase()) ||
      o.item.toLowerCase().includes(search.toLowerCase())
  );

  const columns = [
    { key: 'id', label: 'Order ID', sortable: true },
    { key: 'pharmacy', label: 'Pharmacy', sortable: true },
    { key: 'item', label: 'Medicine', sortable: true },
    { key: 'qty', label: 'Units', sortable: true },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <Badge variant={row.status}>
          {row.status === 'verified' ? 'Dispatched' : 'Pending'}
        </Badge>
      ),
    },
    {
      key: 'action',
      label: 'Action',
      render: (row) => (
        <Button
          size="sm"
          variant={row.status === 'pending' ? 'primary' : 'ghost'}
          leftIcon={<PackageCheck size={14} />}
          onClick={() =>
            addToast({
              title: `Order ${row.id} updated`,
              description: `Dispatch scheduled for ${row.pharmacy}.`,
              variant: 'success',
            })
          }
        >
          {row.status === 'pending' ? 'Dispatch' : 'Details'}
        </Button>
      ),
    },
  ];

  return (
    <DashboardLayout
      roleLabel="Supplier"
      userName="MedSupply Co."
      navItems={SUPPLIER_NAV}
      searchValue={search}
      onSearchChange={setSearch}
      notifications={[
        { id: 's1', title: 'New restock request from Apollo Care Pharmacy', time: '5m ago', read: false },
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        <div>
          <h1 style={{ fontSize: 'var(--mf-text-2xl)' }}>Supplier Dashboard</h1>
          <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
            Fulfill pharmacy restock requests and track cold-chain dispatches.
          </p>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '16px',
          }}
        >
          <Card compact>
            <CardDescription>Pending Orders</CardDescription>
            <div style={{ fontSize: 'var(--mf-text-2xl)', fontWeight: 700, marginTop: '4px' }}>
              9
            </div>
          </Card>
          <Card compact>
            <CardDescription>Dispatched Today</CardDescription>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px', fontSize: 'var(--mf-text-2xl)', fontWeight: 700, color: 'var(--mf-success-text)' }}>
              <CheckCircle2 size={20} />
              <span>24</span>
            </div>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Pharmacy Restock Orders</CardTitle>
              <CardDescription>Orders placed by verified pharmacy owners.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Table columns={columns} data={filteredOrders} />
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
