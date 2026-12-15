import { useState, type FormEvent } from 'react';
import { KeyRound, X } from 'lucide-react';
import { apiRequest } from '../api';

interface ChangePasswordModalProps {
  token: string;
  onClose: () => void;
  onTokenRotated: (nextToken: string) => void;
}

export function ChangePasswordModal({
  token,
  onClose,
  onTokenRotated,
}: ChangePasswordModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const res = await apiRequest<{ message: string; access_token: string }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          token,
          body: {
            current_password: currentPassword,
            new_password: newPassword,
          },
        }
      );
      onTokenRotated(res.access_token);
      setSuccess(res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-[#121216] border border-white/10 rounded-xl max-w-md w-full overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-[#C9A461]" />
            <h2 className="text-sm font-semibold text-zinc-100">Update Password</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-100 p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <p className="text-xs text-zinc-400 leading-relaxed">
            Rotating your password immediately invalidates all other active sessions for this account.
          </p>

          {error && (
            <div className="p-3 text-xs text-red-300 bg-red-950/50 border border-red-500/30 rounded-lg">
              {error}
            </div>
          )}
          {success && (
            <div className="p-3 text-xs text-emerald-300 bg-emerald-950/50 border border-emerald-500/30 rounded-lg">
              {success}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              Current Password
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              New Password (min 8 characters)
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              Confirm New Password
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#09090B] border border-white/10 text-zinc-100 rounded-lg focus:outline-none focus:border-[#C9A461]"
            />
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 px-4 text-xs font-medium text-zinc-300 bg-white/5 hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 py-2.5 px-4 text-xs font-semibold text-[#09090B] bg-[#C9A461] hover:bg-[#DEC086] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              {busy ? 'Updating...' : 'Save Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
