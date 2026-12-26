'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, TARGET_ROLES, normalizeRole } from '@/lib/constants';
import type { AppRole, ManagedProfile, TargetRole, Unit } from '@/lib/types';

type UsersViewProps = {
  supabase: SupabaseClient;
  currentUserId: string | null;
  isSuperAdmin: boolean;
  profiles: ManagedProfile[];
  units: Unit[];
  unitAccess: Record<string, string[]>;
  onRefresh: () => Promise<void>;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
};

export function UsersView({
  supabase,
  currentUserId,
  isSuperAdmin,
  profiles,
  units,
  unitAccess,
  onRefresh,
  onError,
  onNotice,
}: UsersViewProps) {
  if (!isSuperAdmin) {
    return (
      <section className="panel">
        <h2>Akses Terbatas</h2>
        <p className="subtle">Pengelolaan akun, 4 peran RLS, dan nomor WhatsApp PJ hanya tersedia untuk Super Admin.</p>
      </section>
    );
  }

  async function updateRole(id: string, role: TargetRole) {
    if (id === currentUserId) return;
    const { error } = await supabase.from('profiles').update({ role }).eq('id', id);
    if (error) onError(error.message);
    else { onNotice(`Peran diperbarui ke ${ROLE_LABELS[role]}.`); await onRefresh(); }
  }

  async function updatePhone(id: string, phone: string) {
    const { error } = await supabase.from('profiles').update({ phone: phone.trim() || null }).eq('id', id);
    if (error) onError(error.message);
    else onNotice('Nomor WhatsApp PJ disimpan.');
  }

  async function updateActive(id: string, is_active: boolean) {
    if (id === currentUserId) return;
    const { error } = await supabase.from('profiles').update({ is_active }).eq('id', id);
    if (error) onError(error.message);
    else { onNotice(is_active ? 'Akun diaktifkan.' : 'Akun dinonaktifkan.'); await onRefresh(); }
  }

  async function toggleUnit(userId: string, unitId: string) {
    const current = unitAccess[userId] ?? [];
    const exists = current.includes(unitId);
    const { error } = exists
      ? await supabase.from('user_unit_access').delete().eq('user_id', userId).eq('unit_id', unitId)
      : await supabase.from('user_unit_access').insert({ user_id: userId, unit_id: unitId, can_operate: true });
    if (error) onError(error.message);
    else await onRefresh();
  }

  return (
    <>
      <div className="role-guide-grid">
        {TARGET_ROLES.map((r) => (
          <article className="panel" key={r} style={{ marginBottom: 0 }}>
            <span className={`pill ${r === 'super_admin' ? 'accent' : r === 'pj_unit' ? 'ok' : r === 'staff' ? 'violet' : 'neutral'}`}>
              {ROLE_LABELS[r]}
            </span>
            <p className="subtle" style={{ marginTop: 8 }}>{ROLE_DESCRIPTIONS[r]}</p>
          </article>
        ))}
      </div>

      <section className="panel" style={{ marginTop: 14 }}>
        <div className="panel-top">
          <div>
            <h2>Kelola Akun &amp; Cakupan Unit ({profiles.length})</h2>
            <p>Menggantikan 6 peran lama menjadi 4 peran bersih berbasis RLS per unit. Isi nomor WhatsApp untuk notifikasi PJ Fonnte.</p>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr><th>EMAIL / NAMA</th><th>NO. WA (FONNTE)</th><th>PERAN (4 ROLE)</th><th>CAKUPAN UNIT</th><th>STATUS</th></tr>
            </thead>
            <tbody>
              {profiles.map((m) => {
                const eff = normalizeRole(m.role as AppRole);
                const needsUnits = eff === 'pj_unit' || eff === 'staff';
                return (
                  <tr key={m.id}>
                    <td>
                      <b>{m.full_name || '—'}</b>
                      <small>{m.email}</small>
                    </td>
                    <td>
                      <input
                        className="inline-text"
                        defaultValue={m.phone ?? ''}
                        placeholder="0812..."
                        onBlur={(e) => {
                          if (e.target.value.trim() !== String(m.phone ?? '').trim()) {
                            void updatePhone(m.id, e.target.value);
                          }
                        }}
                      />
                    </td>
                    <td>
                      <select value={eff} disabled={m.id === currentUserId} onChange={(e) => void updateRole(m.id, e.target.value as TargetRole)}>
                        {TARGET_ROLES.map((r) => (
                          <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                        ))}
                      </select>
                      {m.role !== eff && <small>Legacy: {m.role}</small>}
                    </td>
                    <td>
                      {needsUnits ? (
                        <details className="unit-access-edit">
                          <summary>{unitAccess[m.id]?.length ?? 0} unit</summary>
                          <div>
                            {units.map((u) => (
                              <label key={u.id}>
                                <input
                                  type="checkbox"
                                  checked={(unitAccess[m.id] ?? []).includes(u.id)}
                                  onChange={() => void toggleUnit(m.id, u.id)}
                                />
                                {u.code}
                              </label>
                            ))}
                          </div>
                        </details>
                      ) : (
                        <span className="subtle">Semua unit</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`active-toggle ${m.is_active ? 'is-active' : ''}`}
                        disabled={m.id === currentUserId}
                        onClick={() => void updateActive(m.id, !m.is_active)}
                      >
                        {m.is_active ? 'Aktif · Nonaktifkan' : 'Nonaktif · Aktifkan'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
