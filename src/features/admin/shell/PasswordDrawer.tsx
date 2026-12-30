'use client';
import { ActionForm } from '@/components/ActionForm/ActionForm.tsx';
import { Drawer } from '@/components/Drawer/Drawer.tsx';
import { api } from '@/lib/api.ts';
import { newPasswordProblem, PASSWORD_HELP, PASSWORD_SAVED } from '../auth/password.ts';
import { usePanel } from './AdminPanel.tsx';
import styles from './PasswordDrawer.module.css';

export function PasswordDrawer({ onClose }: { onClose: () => void }) {
  const { staff, say } = usePanel();
  return (
    <Drawer title="My password" under={staff.name} onClose={onClose}>
      <div className={styles.body}>
        <ActionForm title="Change your password" confirm="Save password" back="Go back without changing" onBack={onClose}
          fields={[
            { name: 'now', as: 'password', label: 'Your password now', help: 'The one you used today' },
            { name: 'next', as: 'newPassword', label: 'New password', help: PASSWORD_HELP },
            { name: 'again', as: 'newPassword', label: 'Type it again', help: 'The same password one more time' },
          ]}
          check={v => !v.text('now') ? 'Type your password.' : newPasswordProblem(v.text('next'), v.text('again'))}
          onConfirm={async v => { await api.post('auth/password', { currentPassword: v.text('now'), newPassword: v.text('next') }); onClose(); say(PASSWORD_SAVED); }} />
      </div>
    </Drawer>
  );
}
