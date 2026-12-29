import { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { API_BASE_URL } from '../utils/api';
import {
  AlertTriangle,
  ClipboardCheck,
  LayoutDashboard,
  Package,
  Plus,
  Tag,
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
  EmptyState,
  Input,
  Modal,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { OrderTrackingBar } from '../components/ui/OrderTrackingBar';
import { useToast } from '../context/ToastContext';
import { apiFetch as fetch } from '../utils/api';


const SUPPLIER_NAV = [
  { label: 'Overview', to: '/supplier', icon: LayoutDashboard },
  { label: 'Low Stock (<20)', to: '/supplier#low-stock', icon: AlertTriangle },
  { label: 'Price Settings', to: '/supplier#price-settings', icon: Tag },
  { label: 'Catalogue', to: '/supplier#catalogue', icon: Package },
  { label: 'Incoming Orders', to: '/supplier#orders', icon: ClipboardCheck },
  { label: 'Deliveries', to: '/supplier#deliveries', icon: Truck },
];

export function SupplierDashboardPage() {
  const location = useLocation();
  const activeSection = location.hash || '#overview';
  const isOverview = activeSection === '#overview';
  const isLowStock = activeSection === '#low-stock';
  const isPriceSettings = activeSection === '#price-settings';
  const isCatalogue = activeSection === '#catalogue';
  const isOrders = activeSection === '#orders';
  const isDeliveries = activeSection === '#deliveries';
  const { token, user } = useAuth();
  const { addToast } = useToast();

  const [catalogue, setCatalogue] = useState([]);
  const [orders, setOrders] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [restockQtyMap, setRestockQtyMap] = useState({});
  const [priceEditMap, setPriceEditMap] = useState({});
  const [priceSearch, setPriceSearch] = useState('');
  const [catForm, setCatForm] = useState({
    medicineId: '1',
    wholesalePrice: '22.00',
    minOrderQty: '10',
    availableStock: '200',
    expectedDeliveryDays: '2',
  });

  const loadData = useCallback(async () => {
    if (!token) return;
    try {
      const headers = { Authorization: `Bearer ${token}` };
      const [catRes, ordRes, notifRes] = await Promise.all([
        fetch(`${API_BASE_URL}/api/supplier/catalogue`, { headers }),
        fetch(`${API_BASE_URL}/api/supplier/orders`, { headers }),
        fetch(`${API_BASE_URL}/api/notifications`, { headers }),
      ]);
      if (catRes.ok) {
        const d = await catRes.json();
        setCatalogue(d.catalogue || []);
      }
      if (ordRes.ok) {
        const d = await ordRes.json();
        setOrders(d.orders || []);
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
  }, [token]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveCatalogue = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch(`${API_BASE_URL}/api/supplier/catalogue`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          medicineId: Number(catForm.medicineId),
          wholesalePrice: Number(catForm.wholesalePrice),
          minOrderQty: Number(catForm.minOrderQty),
          availableStock: Number(catForm.availableStock),
          expectedDeliveryDays: Number(catForm.expectedDeliveryDays),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save catalogue item');
      setAddModalOpen(false);
      addToast({ title: 'Catalogue updated', variant: 'success' });
      loadData();
    } catch (err) {
      addToast({ title: 'Update failed', description: err.message, variant: 'error' });
    }
  };

  const handleOrderAction = async (orderId, action, body = {}) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/supplier/orders/${orderId}/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to ${action} order`);
      addToast({ title: `Order #${orderId} ${data.order?.status || action}`, variant: 'success' });
      loadData();
    } catch (err) {
      addToast({ title: 'Action failed', description: err.message, variant: 'error' });
    }
  };

  const incomingOrders = orders.filter((o) =>
    ['requested', 'quoted', 'accepted'].includes(o.status)
  );
  const deliveryOrders = orders.filter((o) =>
    ['dispatched', 'delivered'].includes(o.status)
  );
  const lowStockItems = catalogue.filter((item) => Number(item.available_stock) < 20);

  const handleIncreaseStock = async (item, addUnits) => {
    const qtyToAdd = Math.max(1, Number.parseInt(addUnits, 10) || 0);
    const nextStock = Number(item.available_stock || 0) + qtyToAdd;
    try {
      const res = await fetch(`${API_BASE_URL}/api/supplier/catalogue/${item.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ availableStock: nextStock }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update stock');
      addToast({
        title: 'Stock increased',
        description: `${item.medicine_name} stock increased to ${nextStock} units (now visible to pharmacies).`,
        variant: 'success',
      });
      loadData();
    } catch (err) {
      addToast({ title: 'Update failed', description: err.message, variant: 'error' });
    }
  };

  const handleUpdatePrice = async (item, nextPriceRaw) => {
    const nextPrice = Number(nextPriceRaw);
    if (!Number.isFinite(nextPrice) || nextPrice < 0) {
      addToast({ title: 'Invalid price', description: 'Enter a valid non-negative price.', variant: 'error' });
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/api/supplier/catalogue/${item.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ wholesalePrice: nextPrice }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not update price');
      addToast({
        title: 'Price updated',
        description: `${item.medicine_name} rate updated to Rs. ${nextPrice.toFixed(2)} (live for pharmacies).`,
        variant: 'success',
      });
      loadData();
    } catch (err) {
      addToast({ title: 'Price update failed', description: err.message, variant: 'error' });
    }
  };

  return (
    <DashboardLayout
      roleLabel="Supplier"
      userName={user?.fullName || 'MedSupply Co.'}
      navItems={SUPPLIER_NAV}
      notifications={notifications}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h1 style={{ fontSize: 'var(--mf-text-2xl)' }}>Supplier Dashboard</h1>
            <p style={{ fontSize: 'var(--mf-text-sm)', color: 'var(--mf-text-muted)' }}>
              Manage your medicine catalogue, incoming pharmacy orders, and scheduled deliveries.
            </p>
          </div>
          {token && (
            <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setAddModalOpen(true)}>
              Add Catalogue Item
            </Button>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {isLowStock && (
          <Card id="low-stock">
            <CardHeader>
              <div>
                <CardTitle>Low Stock Alerts (&lt; 20 units)</CardTitle>
                <CardDescription>
                  Medicines below 20 units or out of stock. Increase stock here to make them available to pharmacies.
                </CardDescription>
              </div>
              <Badge variant={lowStockItems.length > 0 ? 'low-stock' : 'verified'} showIcon={false}>
                {lowStockItems.length} low
              </Badge>
            </CardHeader>
            <CardContent>
              {lowStockItems.length === 0 ? (
                <EmptyState
                  icon={<AlertTriangle size={22} />}
                  title="All medicines well-stocked"
                  description="No medicines are currently below 20 units."
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {lowStockItems.map((item) => {
                    const addVal = restockQtyMap[item.id] ?? '100';
                    const isOut = Number(item.available_stock) === 0;
                    return (
                      <div
                        key={item.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: '10px',
                          padding: '10px 12px',
                          borderRadius: 'var(--mf-radius-sm)',
                          border: '1px solid var(--mf-border)',
                          fontSize: 'var(--mf-text-xs)',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <span>{item.medicine_name} ({item.strength})</span>
                            <Badge variant={isOut ? 'out-of-stock' : 'low-stock'} showIcon={false}>
                              {isOut ? 'Out of Stock (0)' : `Low: ${item.available_stock} left`}
                            </Badge>
                          </div>
                          <div style={{ color: 'var(--mf-text-muted)', marginTop: '2px' }}>
                            Rs. {Number(item.wholesale_price).toFixed(2)} • MOQ: {item.min_order_qty}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <div style={{ width: '90px' }}>
                            <Input
                              type="number"
                              min={1}
                              value={addVal}
                              onChange={(e) =>
                                setRestockQtyMap((prev) => ({ ...prev, [item.id]: e.target.value }))
                              }
                            />
                          </div>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => handleIncreaseStock(item, addVal)}
                          >
                            + Increase Stock
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
          )}

          {isPriceSettings && (
          <Card id="price-settings">
            <CardHeader>
              <div>
                <CardTitle>Price Settings (Dynamic Medicine Rates)</CardTitle>
                <CardDescription>
                  Update wholesale rates anytime. Updated prices immediately apply to pharmacy orders.
                </CardDescription>
              </div>
              <Badge variant="verified" showIcon={false}>
                {catalogue.length} medicines
              </Badge>
            </CardHeader>
            <CardContent>
              <div style={{ marginBottom: '12px' }}>
                <Input
                  placeholder="Search medicine to update price..."
                  value={priceSearch}
                  onChange={(e) => setPriceSearch(e.target.value)}
                />
              </div>
              {catalogue.length === 0 ? (
                <p style={{ fontSize: 'var(--mf-text-xs)', color: 'var(--mf-text-muted)' }}>
                  No medicines in catalogue yet.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '380px', overflowY: 'auto' }}>
                  {catalogue
                    .filter((item) => {
                      const q = priceSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        item.medicine_name?.toLowerCase().includes(q) ||
                        item.strength?.toLowerCase().includes(q)
                      );
                    })
                    .map((item) => {
                      const priceVal =
                        priceEditMap[item.id] ?? Number(item.wholesale_price || 0).toFixed(2);
                      return (
                        <div
                          key={item.id}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '10px',
                            padding: '10px 12px',
                            borderRadius: 'var(--mf-radius-sm)',
                            border: '1px solid var(--mf-border)',
                            fontSize: 'var(--mf-text-xs)',
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 600 }}>
                              {item.medicine_name} ({item.strength})
                            </div>
                            <div style={{ color: 'var(--mf-text-muted)' }}>
                              Current Rate: Rs. {Number(item.wholesale_price).toFixed(2)} • Stock: {item.available_stock}
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <div style={{ width: '110px' }}>
                              <Input
                                type="number"
                                step="0.01"
                                min="0"
                                value={priceVal}
                                onChange={(e) =>
                                  setPriceEditMap((prev) => ({ ...prev, [item.id]: e.target.value }))
                                }
                              />
                            </div>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => handleUpdatePrice(item, priceVal)}
                            >
                              Update Price
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </CardContent>
          </Card>
          )}

          {(isOverview || isCatalogue) && (
          <Card id="catalogue">
            <CardHeader>
              <div>
                <CardTitle>Catalogue</CardTitle>
                <CardDescription>Medicines and wholesale stock you supply.</CardDescription>
              </div>
              <Badge variant="verified" showIcon={false}>{catalogue.length} SKUs</Badge>
            </CardHeader>
            <CardContent>
              {catalogue.length === 0 ? (
                <EmptyState
                  icon={<Package size={22} />}
                  title="No catalogue items yet"
                  description="Your supplied medicines and wholesale pricing will appear here."
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '360px', overflowY: 'auto' }}>
                  {catalogue.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 'var(--mf-radius-sm)',
                        border: '1px solid var(--mf-border)',
                        fontSize: 'var(--mf-text-xs)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{item.medicine_name} ({item.strength})</div>
                        <div style={{ color: 'var(--mf-text-muted)' }}>
                          Rs. {Number(item.wholesale_price).toFixed(2)} • MOQ: {item.min_order_qty} • Stock: {item.available_stock} • ETA: {item.expected_delivery_days}d
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleIncreaseStock(item, 50)}
                      >
                        +50 Stock
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          )}

          {(isOverview || isOrders) && (
          <Card id="orders">
            <CardHeader>
              <div>
                <CardTitle>Incoming Orders</CardTitle>
                <CardDescription>Restock requests from verified pharmacies.</CardDescription>
              </div>
              <Badge variant="pending" showIcon={false}>{incomingOrders.length}</Badge>
            </CardHeader>
            <CardContent>
              {incomingOrders.length === 0 ? (
                <EmptyState
                  icon={<ClipboardCheck size={22} />}
                  title="No incoming orders"
                  description="New pharmacy restock requests will show up here for approval."
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {incomingOrders.map((ord) => (
                    <div
                      key={ord.id}
                      style={{
                        padding: '10px',
                        borderRadius: 'var(--mf-radius-sm)',
                        border: '1px solid var(--mf-border)',
                        fontSize: 'var(--mf-text-xs)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                        <span>{ord.order_code || `PO #${ord.id}`} — {ord.pharmacy_name}</span>
                        <Badge variant={ord.stock_applied || ord.status === 'accepted' ? 'verified' : 'pending'}>
                          {ord.stock_applied ? 'Transaction Completed ✓' : ord.status}
                        </Badge>
                      </div>
                      <div style={{ color: 'var(--mf-text-muted)', marginTop: '4px' }}>
                        {(ord.items || []).map((it) => `${it.medicine_name} × ${it.quantity}`).join(', ')} • Total: Rs. {Number(ord.total_amount).toFixed(2)}
                      </div>
                      {ord.delivery_code && (
                        <div
                          style={{
                            marginTop: '6px',
                            padding: '6px 10px',
                            borderRadius: 'var(--mf-radius-sm)',
                            backgroundColor: 'var(--mf-surface-subtle)',
                            border: '1px dashed var(--mf-primary)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '6px',
                          }}
                        >
                          <span>
                            Delivery / Transaction Code: <strong>{ord.delivery_code}</strong>
                          </span>
                          <span style={{ color: 'var(--mf-text-muted)' }}>
                            Share this code with the Pharmacy Owner
                          </span>
                        </div>
                      )}
                      <OrderTrackingBar status={ord.status} stockApplied={ord.stock_applied} />
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                        {ord.status === 'requested' && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                handleOrderAction(ord.id, 'quote', {
                                  items: (ord.items || []).map((it) => ({
                                    medicineId: it.medicine_id,
                                    quotedUnitPrice: it.unit_price,
                                  })),
                                })
                              }
                            >
                              Quote
                            </Button>
                            <Button size="sm" variant="primary" onClick={() => handleOrderAction(ord.id, 'accept')}>
                              Accept
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => handleOrderAction(ord.id, 'reject', { reason: 'Out of stock' })}
                            >
                              Reject
                            </Button>
                          </>
                        )}
                        {ord.status === 'accepted' && (
                          <Button size="sm" variant="primary" onClick={() => handleOrderAction(ord.id, 'dispatch')}>
                            Mark Dispatched
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          )}

          {(isOverview || isDeliveries) && (
          <Card id="deliveries">
            <CardHeader>
              <div>
                <CardTitle>Deliveries</CardTitle>
                <CardDescription>Dispatches and cold-chain transit status.</CardDescription>
              </div>
              <Badge variant="verified" showIcon={false}>{deliveryOrders.length}</Badge>
            </CardHeader>
            <CardContent>
              {deliveryOrders.length === 0 ? (
                <EmptyState
                  icon={<Truck size={22} />}
                  title="No active deliveries"
                  description="Dispatched orders and delivery tracking details will appear here."
                />
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {deliveryOrders.map((ord) => (
                    <div
                      key={ord.id}
                      style={{
                        padding: '10px',
                        borderRadius: 'var(--mf-radius-sm)',
                        border: '1px solid var(--mf-border)',
                        fontSize: 'var(--mf-text-xs)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600 }}>
                        <span>{ord.order_code || `PO #${ord.id}`} — {ord.pharmacy_name}</span>
                        <Badge variant="verified">{ord.stock_applied ? 'Transaction Completed ✓' : ord.status}</Badge>
                      </div>
                      {ord.delivery_code && (
                        <div
                          style={{
                            marginTop: '6px',
                            padding: '6px 10px',
                            borderRadius: 'var(--mf-radius-sm)',
                            backgroundColor: 'var(--mf-surface-subtle)',
                            border: '1px dashed var(--mf-primary)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexWrap: 'wrap',
                            gap: '6px',
                          }}
                        >
                          <span>
                            Delivery ID: <strong>{ord.delivery_code}</strong>
                          </span>
                          <span style={{ color: 'var(--mf-text-muted)' }}>
                            Share this Delivery ID with the Pharmacy Owner at delivery
                          </span>
                        </div>
                      )}
                      <OrderTrackingBar status={ord.status} stockApplied={ord.stock_applied} />
                      {ord.status === 'dispatched' && (
                        <div style={{ marginTop: '8px' }}>
                          <Button size="sm" variant="primary" onClick={() => handleOrderAction(ord.id, 'deliver')}>
                            Mark Delivered
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          )}
        </div>
      </div>

      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add / Update Catalogue Item"
        description="Configure wholesale price, MOQ, available stock, and delivery lead time."
      >
        <form onSubmit={handleSaveCatalogue} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <Input
            label="Medicine ID"
            type="number"
            value={catForm.medicineId}
            onChange={(e) => setCatForm({ ...catForm, medicineId: e.target.value })}
            required
          />
          <Input
            label="Wholesale Price (Rs.)"
            type="number"
            step="0.01"
            value={catForm.wholesalePrice}
            onChange={(e) => setCatForm({ ...catForm, wholesalePrice: e.target.value })}
            required
          />
          <Input
            label="Minimum Order Qty"
            type="number"
            value={catForm.minOrderQty}
            onChange={(e) => setCatForm({ ...catForm, minOrderQty: e.target.value })}
            required
          />
          <Input
            label="Available Stock"
            type="number"
            value={catForm.availableStock}
            onChange={(e) => setCatForm({ ...catForm, availableStock: e.target.value })}
            required
          />
          <Input
            label="Expected Delivery Days"
            type="number"
            value={catForm.expectedDeliveryDays}
            onChange={(e) => setCatForm({ ...catForm, expectedDeliveryDays: e.target.value })}
            required
          />
          <Button type="submit" variant="primary">Save Item</Button>
        </form>
      </Modal>
    </DashboardLayout>
  );
}
