'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, Activity, Users, FileText } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { RoleCode } from '@/types';
import { useAuth } from '@/providers/AppProviders';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, StateFeedback } from '@/components/ui/primitives';

interface AdminUserRow {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: string;
  userRoles: { role: { code: RoleCode; name: string } }[];
}

interface SystemHealth {
  postgres: { healthy: boolean };
  redis: { healthy: boolean };
  pythonService: { healthy: boolean };
  integrations: Record<string, { healthy: boolean; mode: string }>;
}

interface AuditItem {
  id: string;
  action: string;
  resourceType: string;
  actorRole: string | null;
  createdAt: string;
  actor?: { email: string } | null;
}

export default function AdminDashboardPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const isAdmin = user?.roles.includes('PLATFORM_ADMIN');

  const healthQuery = useQuery({
    queryKey: ['admin-health'],
    enabled: Boolean(isAdmin),
    queryFn: async () => (await apiRequest<SystemHealth>('/admin/system-health')).data,
  });

  const usersQuery = useQuery({
    queryKey: ['admin-users'],
    enabled: Boolean(isAdmin),
    queryFn: async () => (await apiRequest<AdminUserRow[]>('/admin/users')).data,
  });

  const paymentsQuery = useQuery({
    queryKey: ['admin-payments'],
    enabled: Boolean(isAdmin),
    queryFn: async () =>
      (
        await apiRequest<
          {
            id: string;
            amount: string;
            currency: string;
            status: string;
            providerIntentId: string | null;
            reservation: { bookingReference: string };
          }[]
        >('/admin/payments')
      ).data,
  });

  const configsQuery = useQuery({
    queryKey: ['admin-configs'],
    enabled: Boolean(isAdmin),
    queryFn: async () =>
      (await apiRequest<{ id: string; key: string; value: unknown; description: string | null }[]>('/admin/configs'))
        .data,
  });

  const jobFailuresQuery = useQuery({
    queryKey: ['admin-job-failures'],
    enabled: Boolean(isAdmin),
    queryFn: async () =>
      (
        await apiRequest<{ id: string; queueName: string; jobName: string; error: string; status: string }[]>(
          '/admin/job-failures'
        )
      ).data,
  });

  const auditQuery = useQuery({
    queryKey: ['admin-audit'],
    enabled: Boolean(isAdmin),
    queryFn: async () => (await apiRequest<AuditItem[]>('/admin/audit-logs?limit=20')).data,
  });

  const updateRoleMutation = useMutation({
    mutationFn: async (input: { userId: string; role: RoleCode }) =>
      apiRequest(`/admin/users/${input.userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: input.role }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin-users'] });
      queryClient.invalidateQueries({ queryKey: ['admin-audit'] });
    },
  });

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-4xl p-8">
        <StateFeedback
          title="Platform Administrator Access Required"
          description="Sign in with a PLATFORM_ADMIN account to view system health, users, and audit logs."
          tone="error"
        />
      </div>
    );
  }

  const health = healthQuery.data;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="flex items-center gap-3">
        <ShieldCheck className="h-8 w-8 text-primary" />
        <div>
          <h1 className="text-3xl font-bold text-slate-900">Platform Administration Console</h1>
          <p className="text-sm text-muted-foreground">
            Monitor infrastructure health, manage RBAC user roles, and inspect immutable audit logs.
          </p>
        </div>
      </div>

      {/* System Health */}
      <Card className="mt-6 p-5">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Activity className="h-5 w-5 text-primary" />
          Service & Integration Health
        </h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-border p-3 text-xs">
            <div className="text-muted-foreground">PostgreSQL</div>
            <Badge className="mt-1" variant={health?.postgres.healthy ? 'success' : 'danger'}>
              {health?.postgres.healthy ? 'Healthy' : 'Down'}
            </Badge>
          </div>
          <div className="rounded-lg border border-border p-3 text-xs">
            <div className="text-muted-foreground">Redis</div>
            <Badge className="mt-1" variant={health?.redis.healthy ? 'success' : 'warning'}>
              {health?.redis.healthy ? 'Healthy' : 'Degraded'}
            </Badge>
          </div>
          <div className="rounded-lg border border-border p-3 text-xs">
            <div className="text-muted-foreground">FastAPI Pricing</div>
            <Badge className="mt-1" variant={health?.pythonService.healthy ? 'success' : 'warning'}>
              {health?.pythonService.healthy ? 'Healthy' : 'Fallback'}
            </Badge>
          </div>
          {health?.integrations &&
            Object.entries(health.integrations).map(([k, v]) => (
              <div key={k} className="rounded-lg border border-border p-3 text-xs">
                <div className="capitalize text-muted-foreground">{k}</div>
                <Badge className="mt-1" variant={v.healthy ? 'success' : 'danger'}>
                  {v.mode}
                </Badge>
              </div>
            ))}
        </div>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {/* Users & Role Management */}
        <Card className="p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <Users className="h-5 w-5 text-primary" />
            Users & RBAC Roles
          </h2>
          <div className="mt-4 space-y-3">
            {usersQuery.data?.map((u) => {
              const currentRole = u.userRoles[0]?.role.code || 'TRAVELER';
              return (
                <div key={u.id} className="flex items-center justify-between border-b border-border pb-3 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">
                      {u.firstName} {u.lastName}
                    </div>
                    <div className="text-muted-foreground">{u.email}</div>
                  </div>
                  <select
                    value={currentRole}
                    onChange={(e) =>
                      updateRoleMutation.mutate({ userId: u.id, role: e.target.value as RoleCode })
                    }
                    className="h-8 rounded-md border border-input bg-card px-2 text-xs"
                  >
                    <option value="TRAVELER">TRAVELER</option>
                    <option value="PROPERTY_MANAGER">PROPERTY_MANAGER</option>
                    <option value="BOOKING_SUPPORT">BOOKING_SUPPORT</option>
                    <option value="PLATFORM_ADMIN">PLATFORM_ADMIN</option>
                  </select>
                </div>
              );
            })}
          </div>
        </Card>

        {/* Audit Logs */}
        <Card className="p-5">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <FileText className="h-5 w-5 text-primary" />
            Recent Audit Logs
          </h2>
          <div className="mt-4 space-y-2.5 max-h-96 overflow-y-auto">
            {auditQuery.data?.map((log) => (
              <div key={log.id} className="rounded-lg bg-slate-50 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-slate-900">{log.action}</span>
                  <span className="text-muted-foreground">{new Date(log.createdAt).toLocaleString()}</span>
                </div>
                <div className="mt-1 text-muted-foreground">
                  Resource: {log.resourceType} · Actor: {log.actor?.email || 'system'} ({log.actorRole || 'N/A'})
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-lg font-semibold">Recent Payment Records</h2>
          <div className="mt-4 space-y-2 max-h-72 overflow-y-auto text-xs">
            {paymentsQuery.data?.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded bg-slate-50 p-2.5">
                <div>
                  <span className="font-mono font-semibold">{p.reservation.bookingReference}</span>
                  <div className="text-muted-foreground">{p.providerIntentId || 'N/A'}</div>
                </div>
                <div className="text-right">
                  <Badge variant={p.status === 'SUCCEEDED' ? 'success' : 'warning'}>{p.status}</Badge>
                  <div className="mt-0.5 font-semibold">
                    {p.amount} {p.currency}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-lg font-semibold">System Configurations & Job Failures</h2>
          <div className="mt-4 space-y-2 text-xs">
            {configsQuery.data?.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded border border-border p-2.5">
                <div>
                  <div className="font-mono font-semibold">{c.key}</div>
                  <div className="text-muted-foreground">{c.description}</div>
                </div>
                <code className="rounded bg-slate-100 px-2 py-1">{JSON.stringify(c.value)}</code>
              </div>
            ))}
            <div className="pt-2 text-muted-foreground">
              Dead-letter job failures recorded: <strong>{jobFailuresQuery.data?.length ?? 0}</strong>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
