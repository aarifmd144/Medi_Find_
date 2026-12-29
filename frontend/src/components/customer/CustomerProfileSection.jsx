import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Camera, KeyRound, LogOut, Save, ShieldCheck, Trash2, User } from 'lucide-react';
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
} from '../ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { API_BASE_URL, apiFetch as fetch } from '../../utils/api';

const BLOOD_GROUP_OPTIONS = [
  { value: '', label: 'Select blood group' },
  { value: 'A+', label: 'A+' },
  { value: 'A-', label: 'A-' },
  { value: 'B+', label: 'B+' },
  { value: 'B-', label: 'B-' },
  { value: 'AB+', label: 'AB+' },
  { value: 'AB-', label: 'AB-' },
  { value: 'O+', label: 'O+' },
  { value: 'O-', label: 'O-' },
];

export function CustomerProfileSection({
  apiPrefix = '/api/customer',
  idLabel = 'Customer ID',
  fallbackTitle = 'Patient Profile',
  showAccountActions = true,
}) {
  const navigate = useNavigate();
  const { user, token, logout, setSession } = useAuth();
  const { addToast } = useToast();
  const fileInputRef = useRef(null);

  const [loading, setLoading] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const [customerId, setCustomerId] = useState(
    user?.uniqueId || user?.customerId || ''
  );
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(user?.phone || '+91 ');
  const [age, setAge] = useState(user?.age ?? '');
  const [bloodGroup, setBloodGroup] = useState(user?.bloodGroup || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const isCustomerProfile = apiPrefix === '/api/customer';
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;

    async function loadProfile() {
      setLoading(true);
      try {
        const res = await fetch(`${API_BASE_URL}${apiPrefix}/profile`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!active || !data.profile) return;
        const p = data.profile;
        setCustomerId(p.uniqueId || p.customerId || '');
        setFullName(p.fullName || '');
        setEmail(p.email || '');
        setPhone(p.phone || '+91 ');
        setAge(p.age ?? '');
        setBloodGroup(p.bloodGroup || '');
        setAvatarUrl(p.avatarUrl || null);
      } catch {
        // Ignore transient profile load failure
      } finally {
        if (active) setLoading(false);
      }
    }

    loadProfile();
    return () => {
      active = false;
    };
  }, [token, apiPrefix]);

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append('avatar', file);
      const res = await fetch(`${API_BASE_URL}${apiPrefix}/profile/avatar`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to upload profile photo');
      }
      setAvatarUrl(data.profile.avatarUrl);
      setSession({ user: { ...user, ...data.profile }, token });
      addToast({
        title: 'Profile photo updated',
        description: 'Your new profile picture has been saved.',
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Photo upload failed',
        description: err.message,
        variant: 'error',
      });
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await fetch(`${API_BASE_URL}${apiPrefix}/profile`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fullName,
          phone: phone.trim() === '+91' ? '' : phone,
          age: age === '' ? null : Number(age),
          bloodGroup,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not update profile');
      }
      setSession({ user: { ...user, ...data.profile }, token });
      addToast({
        title: 'Profile saved',
        description: 'Your personal and medical details have been updated.',
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Update failed',
        description: err.message,
        variant: 'error',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      addToast({
        title: 'Password mismatch',
        description: 'New password and confirm password do not match.',
        variant: 'error',
      });
      return;
    }

    setSavingPassword(true);
    try {
      const res = await fetch(`${API_BASE_URL}${apiPrefix}/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not change password');
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      addToast({
        title: 'Password changed',
        description: 'Your password has been updated successfully.',
        variant: 'success',
      });
    } catch (err) {
      addToast({
        title: 'Password change failed',
        description: err.message,
        variant: 'error',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const resolvedAvatarSrc = avatarUrl
    ? avatarUrl.startsWith('http')
      ? avatarUrl
      : `${API_BASE_URL}${avatarUrl}`
    : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <Card>
        <CardHeader>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <div
              style={{
                width: '76px',
                height: '76px',
                borderRadius: '50%',
                overflow: 'hidden',
                backgroundColor: 'var(--mf-surface-subtle)',
                border: '2px solid var(--mf-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {resolvedAvatarSrc ? (
                <img
                  src={resolvedAvatarSrc}
                  alt={fullName || 'Customer profile'}
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                <User size={34} style={{ color: 'var(--mf-text-muted)' }} />
              )}
            </div>
            <div>
              <CardTitle>{fullName || fallbackTitle}</CardTitle>
              <CardDescription>{email || 'Manage your MediFind profile details'}</CardDescription>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
                {customerId && (
                  <Badge variant="verified" showIcon={false}>
                    ID: {customerId}
                  </Badge>
                )}
                {bloodGroup && (
                  <Badge variant="info" showIcon={false}>
                    Blood: {bloodGroup}
                  </Badge>
                )}
              </div>
            </div>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleAvatarChange}
              style={{ display: 'none' }}
              aria-label="Upload profile photo"
            />
            <Button
              type="button"
              variant="secondary"
              leftIcon={<Camera size={16} />}
              disabled={uploadingAvatar}
              onClick={() => fileInputRef.current?.click()}
            >
              {uploadingAvatar
                ? 'Uploading...'
                : resolvedAvatarSrc
                  ? 'Change Photo'
                  : 'Upload Photo'}
            </Button>
          </div>
        </CardHeader>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Personal & Medical Details</CardTitle>
            <CardDescription>
              Keep your name, contact number, age, and blood group up to date.
            </CardDescription>
          </div>
          {loading && <Badge variant="pending" showIcon={false}>Loading...</Badge>}
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProfile} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '12px',
              }}
            >
              <Input label={idLabel} value={customerId} readOnly disabled />
              <Input
                label="Full Name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
              <Input
                label="Phone Number"
                placeholder="+91 98765 43210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
              <Input
                label="Age"
                type="number"
                min={1}
                max={120}
                placeholder="e.g. 28"
                value={age}
                onChange={(e) => setAge(e.target.value)}
              />
              <Select
                label="Blood Group"
                value={bloodGroup}
                onChange={(e) => setBloodGroup(e.target.value)}
                options={BLOOD_GROUP_OPTIONS}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                type="submit"
                variant="primary"
                leftIcon={<Save size={16} />}
                disabled={savingProfile}
              >
                {savingProfile ? 'Saving...' : 'Save Profile'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Change Password</CardTitle>
            <CardDescription>
              Use at least 8 characters with uppercase, lowercase, number, and symbol.
            </CardDescription>
          </div>
          <ShieldCheck size={18} style={{ color: 'var(--mf-primary)' }} />
        </CardHeader>
        <CardContent>
          <form onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: '12px',
              }}
            >
              <Input
                label="Current Password"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
              <Input
                label="New Password"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
              <Input
                label="Confirm New Password"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                type="submit"
                variant="secondary"
                leftIcon={<KeyRound size={16} />}
                disabled={savingPassword}
              >
                {savingPassword ? 'Updating...' : 'Update Password'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {showAccountActions && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Account Actions</CardTitle>
              <CardDescription>Switch accounts, sign out, or permanently delete your MediFind account.</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                <Link to="/login" className="mf-btn mf-btn--secondary">
                  Switch account
                </Link>
                <Button
                  type="button"
                  variant="ghost"
                  leftIcon={<LogOut size={16} />}
                  onClick={async () => {
                    await logout();
                    navigate('/login', { replace: true });
                  }}
                >
                  Sign out
                </Button>
              </div>

              {isCustomerProfile && (
                <Button
                  type="button"
                  variant="outline"
                  style={{ color: 'var(--mf-danger, #dc2626)', borderColor: 'var(--mf-danger, #dc2626)' }}
                  leftIcon={<Trash2 size={16} />}
                  onClick={() => setDeleteConfirmOpen(true)}
                >
                  Delete Account
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Modal
        open={deleteConfirmOpen}
        onClose={() => (deletingAccount ? null : setDeleteConfirmOpen(false))}
        title="Delete Account Permanently?"
        description="This action cannot be undone. All your profile details, reservations, prescriptions, and reminders will be permanently deleted."
      >
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '8px' }}>
          <Button
            type="button"
            variant="ghost"
            disabled={deletingAccount}
            onClick={() => setDeleteConfirmOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            style={{ backgroundColor: 'var(--mf-danger, #dc2626)', borderColor: 'var(--mf-danger, #dc2626)' }}
            disabled={deletingAccount}
            onClick={async () => {
              setDeletingAccount(true);
              try {
                const res = await fetch(`${API_BASE_URL}/api/customer/account`, {
                  method: 'DELETE',
                  headers: { Authorization: `Bearer ${token}` },
                });
                const data = await res.json();
                if (!res.ok) {
                  throw new Error(data.error || 'Could not delete account');
                }
                setDeleteConfirmOpen(false);
                addToast({
                  title: 'Account deleted',
                  description: 'Your account and all data have been permanently deleted.',
                  variant: 'info',
                });
                await logout();
                navigate('/login', { replace: true });
              } catch (err) {
                addToast({
                  title: 'Delete failed',
                  description: err.message || 'Could not delete account.',
                  variant: 'error',
                });
              } finally {
                setDeletingAccount(false);
              }
            }}
          >
            {deletingAccount ? 'Deleting...' : 'Yes, Delete My Account'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
