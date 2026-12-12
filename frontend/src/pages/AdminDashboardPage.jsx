import { useState } from 'react';
import {
  BarChart3,
  Building2,
  LayoutDashboard,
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
  Stepper,
  Table,
} from '../components/ui';
import { useToast } from '../context/ToastContext';

const ADMIN_NAV = [
  { label: 'Overview', to: '/admin', icon: LayoutDashboard },
  { label: 'Pharmacy Verification', to: '/admin#verify', icon: ShieldCheck },
  { label: 'Analytics', to: '/admin#analytics', icon: BarChart3 },
];

const VERIFICATION_QUEUE = [
  { id: 1, pharmacy: 'GreenCross Medicals', licence: 'TN-CHN-882910', city: 'Chennai', status: 'pending' },
  { id: 2, pharmacy: 'Apollo Care Pharmacy', licence: 'TN-CHN-441022', city: 'Chennai', status: 'verified' },
  { id: 3, pharmacy: 'Sunrise Chemists', licence: 'TN-MDU-102938', city: 'Madurai', status: 'rejected' },
];

export function AdminDashboardPage() {
  const { addToast } = useToast();
  const [search, setSearch] = useState('');

  const filteredQueue = VERIFICATION_QUEUE.filter(
    (item) =>
      !search ||
      item.pharmacy.toLowerCase().includes(search.toLowerCase()) ||
      item.licence.toLowerCase().includes(search.toLowerCase())
  );

  const columns = [
    { key: 'pharmacy', label: 'Pharmacy', sortable: true },
    { key: 'licence', label: 'Licence No.', sortable: true },
    { key: 'city', label: 'City', sortable: true },
    {
      key: 'status',
      label: 'Verification',
      render: (row) => <Badge variant={row.status} />,
    },
    {
      key: 'actions',
      label: 'Review',
      render: (row) => (
        <div style={{ display: 'flex', gap: '8px' }}>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              addToast({
                title: `${row.pharmacy} approved`,
                description: 'Pharmacy is now live in customer search.',
                variant: 'success',
              })
            }
          >
            Approve
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              addToast({
                title: `${row.pharmacy} flagged`,
                description: 'Requested clearer shop photo and GPS verification.',
                variant: 'warning',
              })
            }
          >
            Reject
          </Button>
        </div>
      ),
    },
  ];

  return (
    <DashboardLayout
      roleLabel="Admin"
      userName="Meera (Admin)"
      navItems={ADMIN_NAV}
      searchValue={search}
      onSearchChange={setSearch}
      notifications={[
        { id: 'a1', title: '1 pharmacy awaiting licence & GPS review', time: '15m ago', read: false },
      ]}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        <div>
          <h1 style={{ fontSize: 'var(--mf-text-2xl)' }}>Admin Dashboard</h1>
          <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
            Verify pharmacy licences, shop photos, and GPS coordinates before listing.
          </p>
        </div>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Verification Pipeline</CardTitle>
              <CardDescription>Standard 4-stage onboarding check for new pharmacies.</CardDescription>
            </div>
            <Building2 size={20} style={{ color: 'var(--mf-primary-text)' }} />
          </CardHeader>
          <CardContent>
            <Stepper
              currentStep={2}
              steps={[
                { label: 'Licence Uploaded' },
                { label: 'Shop Photo' },
                { label: 'GPS Verified' },
                { label: 'Approved' },
              ]}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div>
              <CardTitle>Pharmacy Verification Queue</CardTitle>
              <CardDescription>Review submitted documents and approve verified pharmacies.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Table columns={columns} data={filteredQueue} />
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
