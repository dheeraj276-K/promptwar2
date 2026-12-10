import { useMemo, useState } from 'react';
import { Bell, CheckCheck, Sparkles } from 'lucide-react';
import { NotificationRecord } from '../types/domain';

interface NotificationsViewProps {
  notifications: NotificationRecord[];
  onMarkRead: (notificationId: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onOpenRelatedMatch: (matchId: string) => void;
}

export function NotificationsView({
  notifications,
  onMarkRead,
  onMarkAllRead,
  onOpenRelatedMatch,
}: NotificationsViewProps) {
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');

  const sorted = useMemo(() => {
    return [...notifications]
      .filter((n) => (filterMode === 'unread' ? !n.read : true))
      .sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [notifications, filterMode]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <section aria-labelledby="notifications-heading" className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="notifications-heading" className="text-2xl font-display font-semibold text-slate-900">
            Notifications Center
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Deduplicated multi-agent alerts for candidate matches, verification status, and
            recovery handovers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1" role="group" aria-label="Notification filter">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-3 py-1 text-xs font-medium rounded-md ${
                filterMode === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              All ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('unread')}
              className={`px-3 py-1 text-xs font-medium rounded-md ${
                filterMode === 'unread' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void onMarkAllRead()}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Mark All Read
            </button>
          )}
        </div>
      </div>

      {sorted.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <Bell className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <div className="text-sm font-medium text-slate-900">
            {filterMode === 'unread' ? 'All caught up' : 'No notifications yet'}
          </div>
          <p className="text-xs text-slate-500">
            Alerts appear here when the Matching or Verification Agents detect updates.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sorted.map((notif) => (
            <article
              key={notif.id}
              className={`border rounded-xl p-4 flex flex-wrap items-start justify-between gap-4 transition-colors ${
                notif.read
                  ? 'bg-white border-slate-200'
                  : 'bg-blue-50/50 border-blue-200'
              }`}
            >
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-2 text-xs text-slate-500 font-mono tabular-nums">
                  <Sparkles className="w-3.5 h-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                  <span>{notif.type.replace(/_/g, ' ')}</span>
                  <span>·</span>
                  <span>{new Date(notif.createdAtMs).toLocaleString()}</span>
                  {!notif.read && (
                    <>
                      <span>·</span>
                      <span className="font-sans font-semibold text-blue-700">Unread</span>
                    </>
                  )}
                </div>
                <h3 className="text-sm font-semibold text-slate-900">{notif.title}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{notif.message}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {notif.relatedMatchId && (
                  <button
                    type="button"
                    onClick={() => onOpenRelatedMatch(notif.relatedMatchId!)}
                    className="px-3 py-1.5 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800"
                  >
                    Inspect Match
                  </button>
                )}
                {!notif.read && (
                  <button
                    type="button"
                    onClick={() => void onMarkRead(notif.id)}
                    className="px-3 py-1.5 border border-slate-300 bg-white text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50"
                  >
                    Mark Read
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
