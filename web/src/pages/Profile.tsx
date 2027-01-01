import { PageHeader } from '../ui';

const SPARKMAILR = 'https://www.sparkmailr.app';

export type ProfileUser = { name: string | null; email: string };

export function profileInitials(user?: ProfileUser | null) {
  return (user?.name?.trim()?.slice(0, 1) || user?.email?.slice(0, 1) || '?').toUpperCase();
}

export default function ProfilePage({ user, onLogout }: { user?: ProfileUser | null; onLogout: () => void }) {
  const name = user?.name?.trim() || 'My profile';
  return (
    <div className="narrow stack">
      <PageHeader kicker="User profile" title={name} sub="This is the SparkMailer account signed in to InboxIQ.">
        <a className="btn" href={`${SPARKMAILR}/profile`} target="_blank" rel="noreferrer">Manage in SparkMailer</a>
        <button className="btn" type="button" onClick={onLogout}>Log out</button>
      </PageHeader>
      <section className="card accent profile-page">
        <span className="profile-avatar lg">{profileInitials(user)}</span>
        <dl className="facts">
          <dt>Display name</dt>
          <dd>{user?.name?.trim() || '—'}</dd>
          <dt>Account email</dt>
          <dd>{user?.email || '—'}</dd>
        </dl>
      </section>
    </div>
  );
}
