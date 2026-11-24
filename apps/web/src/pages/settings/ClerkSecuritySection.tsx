import { useClerk } from '@clerk/react';
import { Button } from '../../components/ui/Button';

/** Settings section for Clerk accounts: email, password and 2FA live in Clerk's own profile UI. */
export default function ClerkSecuritySection() {
  const clerk = useClerk();
  return (
    <section className="flex flex-col gap-4 border-b border-separator py-6 last:border-b-0">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base font-semibold text-fg">Sign-in and security</h2>
        <p className="text-sm text-fg-secondary">
          Your email, password and two-step verification are managed by Clerk.
        </p>
      </div>
      <div>
        <Button
          onClick={() => {
            clerk.openUserProfile();
          }}
        >
          Manage sign-in and security
        </Button>
      </div>
    </section>
  );
}
