import { DISCLOSURE_INITIALLY_OPEN } from "./disclosure-default";
import CatalogBadge from "./CatalogBadge";
import SearchSelect from "./SearchSelect";
import { confirmAction } from "./ConfirmDialog";
import { IconDetails, SearchField } from "./PoolControls";
import { AppButton, AppIcon } from "./AppIcon";
import { useEffect, useRef, useState, Suspense } from "react";
import { lazyWithRecovery as lazy } from "./lazy-module";
const GlobalAdmin = lazy(() => import("./GlobalAdmin"));
import { invitationMessage, whatsAppInvitation } from "./user-invitation";
import "./user-registration.css";
import type { FormEvent } from "react";
import { supabase as db } from "./client";
import type { CatalogRow } from "./sheet-model";
const modules = [
  ["catalog", "Catálogo"],
  ["inventory", "Compras e inventario"],
  ["production", "Fórmulas y producción"],
  ["sales", "Clientes y ventas"],
  ["reports", "Reportes"],
];
function ModuleAccess({
  member,
  company,
  onSaved,
}: {
  member: CatalogRow;
  company: string;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState(() =>
      modules.map(
        ([module]) =>
          member.modules.find((m: any) => m.module === module) || {
            module,
            read: module === "catalog",
            write: module === "catalog" && member.role === "editor",
          },
      ),
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <IconDetails>
      <summary>Módulos de {member.email}</summary>
      <div className="module-access">
        {values.map((v: any, i: number) => (
          <div key={v.module}>
            <strong>{modules[i][1]}</strong>
            <label className="check-label">
              <input
                type="checkbox"
                checked={v.read}
                onChange={(e) =>
                  setValues(
                    values.map((m: any, n: number) =>
                      n === i
                        ? {
                            ...m,
                            read: e.target.checked,
                            write: e.target.checked && m.write,
                          }
                        : m,
                    ),
                  )
                }
              />
              Consultar
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={v.write}
                onChange={(e) =>
                  setValues(
                    values.map((m: any, n: number) =>
                      n === i
                        ? {
                            ...m,
                            write: e.target.checked,
                            read: m.read || e.target.checked,
                          }
                        : m,
                    ),
                  )
                }
              />
              Editar
            </label>
          </div>
        ))}
      </div>
      {error && (
        <p className="error" role="alert">
          <AppIcon name="status.error" />
          {error}
        </p>
      )}
      <AppButton
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const { error } = await db.rpc("set_member_modules", {
            p_company: company,
            p_user: member.id,
            p_modules: values,
          });
          if (error) setError(error.message);
          else await onSaved();
          setBusy(false);
        }}
      >
        Guardar módulos
      </AppButton>
    </IconDetails>
  );
}
const registrationStates = {
  registration: "Pendiente de registro",
  permissions: "Pendiente de permisos",
  active: "Activo",
  inactive: "Inactivo",
};

type CompanyRegistration = {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: keyof typeof registrationStates;
};

function CompanyMembers({ company, onChanged }: {
  company: string;
  onChanged?: () => Promise<unknown>;
}) {
  const [members, setMembers] = useState<CatalogRow[]>([]);
  const [records, setRecords] = useState<CompanyRegistration[]>([]);
  const [companyName, setCompanyName] = useState("");
  const [draft, setDraft] = useState<CompanyRegistration | null>(null);
  const [share, setShare] = useState<CompanyRegistration | null>(null);
  const [assign, setAssign] = useState<{ email: string; role: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const registration = async (action: string, data: object = {}) => {
    const result = await db.rpc("company_user_registration", {
      p_company: company, p_action: action, p_data: data,
    });
    if (result.error?.code === "23514") {
      throw new Error("Revisa el nombre, correo y teléfono con código de país.");
    }
    if (result.error) throw result.error;
    return result.data as { company: string; records: CompanyRegistration[] };
  };

  async function load() {
    const [pending, current] = await Promise.all([
      registration("list"),
      db.rpc("list_members", { p_company: company }),
    ]);
    if (current.error) throw current.error;
    setCompanyName(pending.company);
    setMembers(current.data || []);
    setRecords(pending.records);
  }

  async function run(task: () => Promise<void>) {
    if (operation.current) return;
    operation.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await task();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      operation.current = false;
      setBusy(false);
    }
  }

  useEffect(() => { void run(load); }, [company]);

  const memberByEmail = new Map(members.map(member => [member.email.toLowerCase(), member]));
  const entries = [
    ...records,
    ...members.filter(member => !records.some(record => record.email === member.email.toLowerCase()))
      .map(member => ({ id: "", name: "", phone: "", status: "active" as const, email: member.email })),
  ];
  const message = share ? invitationMessage(share.name, companyName, share.email) : "";
  const copy = async (entry: CompanyRegistration) => {
    await navigator.clipboard.writeText(invitationMessage(entry.name, companyName, entry.email));
    setNotice("Mensaje copiado.");
  };
  const close = () => {
    setDraft(null);
    setAssign(null);
    setShare(null);
    setError("");
  };
  const changeAccess = (action: string, data: object, prompt: string) => {
    void run(async () => {
      if (!await confirmAction(prompt)) return;
      await registration(action, data);
      await load();
      await onChanged?.();
    });
  };

  return <section className="registration-members">
    <header className="registration-heading">
      <h3>Usuarios de la empresa</h3>
      <div className="actions">
        <AppButton type="button" disabled={busy || !companyName}
          onClick={() => { close(); setDraft({ id: "", name: "", email: "", phone: "", status: "registration" }); }}>
          Nuevo usuario
        </AppButton>
        <AppButton type="button" className="secondary" disabled={busy} onClick={() => void run(load)}>
          Actualizar
        </AppButton>
      </div>
    </header>
    {error && !draft && !assign && !share && <p className="error" role="alert">{error}</p>}
    {notice && !share && <p role="status">{notice}</p>}
    <ul className="member-list">
      {entries.map(entry => {
        const member = memberByEmail.get(entry.email.toLowerCase());
        const pending = entry.status === "registration" || entry.status === "permissions";
        return <li key={entry.email}>
          <div className="registration-row">
            <div><strong>{entry.name || entry.email}</strong>
              {entry.name && <div className="muted">{entry.email}</div>}
              {member && <div className="muted">{member.role === "admin" ? "Administrador de empresa" : "Usuario operativo"}{member.self && " · Tu cuenta"}</div>}
            </div>
            <span className={`registration-status registration-status--${entry.status}`}>{registrationStates[entry.status]}</span>
          </div>
          <div className="actions registration-actions">
            {pending && <>
              <a href={whatsAppInvitation(invitationMessage(entry.name, companyName, entry.email), entry.phone)} target="_blank" rel="noopener noreferrer">Invitar por WhatsApp</a>
              <button type="button" className="secondary" disabled={busy} onClick={() => void run(() => copy(entry))}>Copiar mensaje</button>
              <button type="button" className="secondary" disabled={busy} onClick={() => changeAccess("cancel", { id: entry.id }, "¿Cancelar el registro pendiente?")}>Cancelar registro</button>
            </>}
            {entry.id && <button type="button" className="secondary" disabled={busy} onClick={() => { close(); setDraft(entry); }}>Editar datos</button>}
            {(entry.status === "permissions" || (member && !member.self)) &&
              <button type="button" className="secondary" disabled={busy} onClick={() => {
                close(); setAssign({ email: entry.email, role: member?.role || "viewer" });
              }}>{member ? "Editar rol" : "Asignar permisos"}</button>}
            {member && !member.self && <button type="button" className="secondary" disabled={busy}
              onClick={() => changeAccess("deactivate", { user: member.id }, "¿Desactivar el acceso a esta empresa?")}>Desactivar acceso</button>}
            {entry.status === "inactive" && <button type="button" className="secondary" disabled={busy}
              onClick={() => changeAccess("reactivate", { id: entry.id }, "¿Restaurar el rol y los permisos anteriores?")}>Reactivar acceso</button>}
          </div>
          {member && !member.self && member.role !== "admin" &&
            <ModuleAccess key={member.id + JSON.stringify(member.modules)} member={member} company={company} onSaved={load} />}
        </li>;
      })}
    </ul>
    {(draft || share || assign) && <div className="overlay">
      <section className="modal operations-dialog registration-dialog" role="dialog" aria-modal="true"
        aria-label={draft ? (draft.id ? "Editar registro" : "Nuevo usuario") : share ? "Compartir invitación" : "Acceso a la empresa"}>
        <h2>{draft ? (draft.id ? "Editar registro" : "Nuevo usuario") : share ? "Compartir invitación" : "Acceso a la empresa"}</h2>
        {error && <p className="error" role="alert">{error}</p>}
        {notice && share && <p role="status">{notice}</p>}
        {draft && <form onSubmit={event => {
          event.preventDefault();
          void run(async () => {
            const phone = draft.phone.trim().replace(/[\s()-]/g, "");
            if (phone && !/^\+[1-9]\d{6,14}$/.test(phone)) throw new Error("Escribe el número con código de país, por ejemplo +502 seguido del número.");
            await registration("save", { ...draft, id: draft.id || undefined, phone });
            setDraft(null);
            if (!draft.id) setShare({ ...draft, email: draft.email.trim().toLowerCase(), name: draft.name.trim(), phone });
            await load();
          });
        }}>
          <label>Nombre completo<input required maxLength={120} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
          <label>Correo electrónico<input type="email" required maxLength={254} value={draft.email}
            readOnly={Boolean(draft.id && draft.status !== "registration")} onChange={e => setDraft({ ...draft, email: e.target.value })} /></label>
          <label>Teléfono con código de país<input type="tel" maxLength={25} value={draft.phone} onChange={e => setDraft({ ...draft, phone: e.target.value })} /></label>
          <p className="muted">Empresa · {companyName}</p>
          <div className="actions"><AppButton type="button" className="secondary" disabled={busy} onClick={close}>Cancelar</AppButton>
            <AppButton disabled={busy}>Guardar usuario</AppButton></div>
        </form>}
        {share && <>
          <textarea aria-label="Mensaje de invitación" readOnly rows={7} value={message} />
          <div className="actions"><a href={whatsAppInvitation(message, share.phone)} target="_blank" rel="noopener noreferrer">Enviar invitación por WhatsApp</a>
            <AppButton type="button" className="secondary" disabled={busy} onClick={() => void run(() => copy(share))}>Copiar mensaje</AppButton>
            <AppButton type="button" className="secondary" disabled={busy} onClick={close}>Cerrar</AppButton></div>
        </>}
        {assign && <form onSubmit={event => {
          event.preventDefault();
          void run(async () => {
            if (memberByEmail.get(assign.email.toLowerCase())?.role !== assign.role) {
              const result = await db.rpc("assign_member", { p_company: company, p_email: assign.email, p_role: assign.role });
              if (result.error) throw result.error;
            }
            setAssign(null);
            await load();
            await onChanged?.();
          });
        }}>
          <p>{assign.email}</p>
          <label>Acceso<SearchSelect value={assign.role} onChange={event => setAssign({ ...assign, role: event.target.value })}>
            <option value="admin">Administrador de empresa</option>
            <option value="viewer">Usuario operativo · consulta de catálogo</option>
            <option value="editor">Usuario operativo · edición de catálogo</option>
          </SearchSelect></label>
          <div className="actions"><AppButton type="button" className="secondary" disabled={busy} onClick={close}>Cancelar</AppButton>
            <AppButton disabled={busy}>Aplicar acceso</AppButton></div>
        </form>}
      </section>
    </div>}
  </section>;
}

export function Members(props: { company?: string; corporation?: string; onChanged?: () => Promise<unknown> }) {
  return props.company && !props.corporation
    ? <CompanyMembers key={props.company} company={props.company} onChanged={props.onChanged} />
    : <CorporationMembers {...props} />;
}

function CorporationMembers({
  company,
  corporation,
  onChanged,
}: {
  company?: string;
  corporation?: string;
  onChanged?: () => Promise<unknown>;
}) {
  const [members, setMembers] = useState<CatalogRow[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  async function load() {
    const { data, error } = await db.rpc("list_members", {
      p_company: company || null,
      p_corporation: corporation || null,
    });
    if (error) setError(error.message);
    else setMembers(data || []);
  }
  useEffect(() => {
    void load();
  }, [company, corporation]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    const { error } = await db.rpc("assign_member", {
      p_company: company || null,
      p_corporation: corporation || null,
      p_email: String(f.get("email")),
      p_role: String(f.get("role")),
    });
    if (error) setError(error.message);
    else {
      setNotice("Acceso actualizado.");
      await load();
      await onChanged?.();
    }
    setBusy(false);
  }
  return (
    <section>
      <h3>
        {corporation
          ? "Administradores de corporación"
          : "Usuarios de la empresa"}
      </h3>
      <p className="muted">
        La cuenta debe registrarse y verificar el correo. No puedes modificar
        tus propios permisos.
      </p>
      {error && (
        <p className="error" role="alert">
          <AppIcon name="status.error" />
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <form onSubmit={save}>
        <label>
          Correo de la cuenta
          <input type="email" name="email" required />
        </label>
        <label>
          Acceso
          <SearchSelect name="role">
            {corporation ? (
              <>
                <option value="corporation_admin">
                  Administrador de corporación
                </option>
                <option value="remove_corporation">
                  Retirar acceso a la corporación
                </option>
              </>
            ) : (
              <>
                <option value="viewer">
                  Usuario operativo · consulta de catálogo
                </option>
                <option value="editor">
                  Usuario operativo · edición de catálogo
                </option>
                <option value="admin">Administrador de empresa</option>
                <option value="remove">Retirar acceso a esta empresa</option>
              </>
            )}
          </SearchSelect>
        </label>
        <AppButton disabled={busy}>Aplicar acceso</AppButton>
      </form>
      <ul className="member-list">
        {members.map((m) => (
          <li key={m.id}>
            <strong>{m.email}</strong>
            <p className="muted">
              {m.role === "corporation_admin"
                ? "Administrador de corporación"
                : m.role === "admin"
                  ? "Administrador de empresa"
                  : "Usuario operativo"}
              {m.self ? " · Tu cuenta" : ""}
            </p>
            {company && !m.self && m.role !== "admin" && (
              <ModuleAccess
                key={m.id + JSON.stringify(m.modules)}
                member={m}
                company={company}
                onSaved={load}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function OrganizationAdmin({
  companies,
  corporations,
  canCreate,
  onSaved,
  onConfigure,
}: {
  companies: CatalogRow[];
  corporations: CatalogRow[];
  canCreate: boolean;
  onSaved: () => Promise<void>;
  onConfigure?: (id: string) => void;
}) {
  const [query, setQuery] = useState(""),
    [dialog, setDialog] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [dirty, setDirty] = useState(false),
    [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const groups = [...corporations];
  for (const c of companies)
    if (c.corporation_id && !groups.some((g) => g.id === c.corporation_id))
      groups.push({
        id: c.corporation_id,
        name: c.corporation_name || "Corporación",
        manage: false,
      });
  function open(value: any) {
    setError("");
    setDirty(false);
    setDialog(value);
  }
  async function close() {
    if (busy) return;
    if (
      dirty &&
      !(await confirmAction("Hay cambios sin guardar. ¿Descartarlos?"))
    )
      return;
    setDialog(null);
  }
  function toggle(id: string) {
    setExpanded((old) => ({ ...old, [id]: !(old[id] ?? DISCLOSURE_INITIALLY_OPEN) }));
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      const r = await db.rpc("manage_structure", {
        p_action: dialog.type,
        p_id: dialog.row?.id || null,
        p_parent: dialog.parent || null,
        p_name: String(f.get("name") || ""),
        p_active: f.get("active") !== "false",
      });
      if (r.error) throw r.error;
      await onSaved();
      setDialog(null);
      setDirty(false);
      setNotice("Cambios guardados.");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const q = query.trim().toLocaleLowerCase();
  return (
    <section className="admin-structure org-hierarchy">
      <Suspense fallback={null}>
        <GlobalAdmin />
      </Suspense>
      <div className="hierarchy-toolbar">
        <div>
          <p className="eyebrow">ADMINISTRACIÓN AUTORIZADA</p>
          <h2>Corporaciones y accesos</h2>
        </div>
        {canCreate && (
          <AppButton
            onClick={() =>
              open({ type: "create_corporation", title: "Nueva corporación" })
            }
          >
            Nueva corporación
          </AppButton>
        )}
      </div>
      <label>
        Buscar corporación o empresa
        <SearchField
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
          placeholder="Buscar por nombre…"
        />
      </label>
      {notice && <p role="status">{notice}</p>}
      {groups
        .filter(
          (g) =>
            g.name.toLocaleLowerCase().includes(q) ||
            companies.some(
              (c) =>
                c.corporation_id === g.id &&
                c.name.toLocaleLowerCase().includes(q),
            ),
        )
        .map((g) => {
          const children = companies.filter((c) => c.corporation_id === g.id),
            shown = children.filter(
              (c) =>
                g.name.toLocaleLowerCase().includes(q) ||
                c.name.toLocaleLowerCase().includes(q),
            ),
            isOpen = expanded[g.id] ?? DISCLOSURE_INITIALLY_OPEN;
          return (
            <section className="corporation-node" key={g.id}>
              <div className="hierarchy-row">
                <button type="button" className="tree-label corporation-title" aria-expanded={isOpen} onClick={() => toggle(g.id)}>
                  <AppIcon name={isOpen ? "action.collapse" : "action.expand"} />
                  <span>
                    <strong>{g.name}</strong>
                    <small>
                      {children.length} {children.length === 1 ? "empresa autorizada" : "empresas autorizadas"}
                      {g.active === false ? " · Inactiva" : ""}
                    </small>
                  </span>
                </button>
                <div className="tree-actions">
                  {g.manage && (
                    <>
                      <AppButton
                        className="secondary catalog-icon-button"
                        type="button" iconKey="action.edit"
                        aria-label={"Editar corporación " + g.name} title={"Editar corporación " + g.name}
                        onClick={() =>
                          open({
                            type: "rename_corporation",
                            title: "Editar corporación",
                            row: g,
                          })
                        }
                       />
                      <AppButton
                        className="secondary catalog-icon-button"
                        type="button" iconKey="action.access"
                        aria-label={"Administrar accesos de " + g.name} title={"Administrar accesos de " + g.name}
                        onClick={() =>
                          open({
                            type: "access_corp",
                            title: "Accesos de " + g.name,
                            row: g,
                          })
                        }
                       />
                      <AppButton
                        className="secondary catalog-icon-button"
                        type="button" iconKey="action.add"
                        aria-label={"Agregar empresa a " + g.name} title={"Agregar empresa a " + g.name}
                        onClick={() =>
                          open({
                            type: "create_company",
                            title: "Agregar empresa a " + g.name,
                            parent: g.id,
                          })
                        }
                       />
                    </>
                  )}
                </div>
              </div>
              {isOpen && (
                <div className="company-branches">
                  {shown.map((c) => (
                    <div className="hierarchy-row company-node" key={c.id}>
                      <div className="tree-label">
                        <strong>{c.name}</strong>
                        <CatalogBadge active={c.active !== false} label={c.active !== false ? "Activa" : "Inactiva"} />
                      </div>
                      <div className="tree-actions">
                        {c.manage && (
                          <>
                            <AppButton
                              className="secondary catalog-icon-button"
                              type="button" iconKey="action.edit"
                              aria-label={"Editar empresa " + c.name} title={"Editar empresa " + c.name}
                              onClick={() =>
                                open({
                                  type: "edit_company",
                                  title: "Editar empresa",
                                  row: c,
                                })
                              }
                             />
                            <AppButton
                              className="secondary catalog-icon-button"
                              type="button" iconKey="action.access"
                              aria-label={"Administrar accesos de " + c.name} title={"Administrar accesos de " + c.name}
                              onClick={() =>
                                open({
                                  type: "access_company",
                                  title: "Accesos de " + c.name,
                                  row: c,
                                })
                              }
                             />
                            {onConfigure && (
                              <AppButton type="button" className="secondary catalog-icon-button"
                                iconKey="module.settings" disabled={c.active === false}
                                aria-label={"Configurar " + c.name} title={"Configurar " + c.name}
                                onClick={() => onConfigure(c.id)} />
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                  {!shown.length && (
                    <p className="muted">No hay empresas para mostrar.</p>
                  )}
                </div>
              )}
            </section>
          );
        })}
      {!groups.length && <p>No tienes corporaciones o empresas asignadas.</p>}
      {groups.length > 0 &&
        q &&
        !groups.some(
          (g) =>
            g.name.toLocaleLowerCase().includes(q) ||
            companies.some(
              (c) =>
                c.corporation_id === g.id &&
                c.name.toLocaleLowerCase().includes(q),
            ),
        ) && <p>No se encontraron coincidencias.</p>}
      {dialog && (
        <div className="overlay">
          <section
            className="modal operations-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={dialog.title}
          >
            <div className="hierarchy-toolbar">
              <h2>{dialog.title}</h2>
              {dialog.type.includes("company") && (
                <AppButton
                  className="secondary"
                  iconKey="action.back"
                  disabled={busy}
                  onClick={close}
                >
                  Volver a la corporación
                </AppButton>
              )}
              <AppButton className="secondary" disabled={busy} onClick={close}>
                Cerrar
              </AppButton>
            </div>
            {error && (
              <p role="alert" className="error">
                <AppIcon name="status.error" />
                {error}
              </p>
            )}
            {dialog.type.startsWith("access_") ? (
              <Members
                key={dialog.type + dialog.row.id}
                company={
                  dialog.type === "access_company" ? dialog.row.id : undefined
                }
                corporation={
                  dialog.type === "access_corp" ? dialog.row.id : undefined
                }
              />
            ) : (
              <form onSubmit={save} onChange={() => setDirty(true)}>
                <label>
                  Nombre
                  <input
                    name="name"
                    required
                    maxLength={120}
                    defaultValue={dialog.row?.name || ""}
                  />
                </label>
                {dialog.type === "edit_company" && (
                  <label>
                    Estado
                    <SearchSelect
                      name="active"
                      defaultValue={String(dialog.row.active !== false)}
                    >
                      <option value="true">Activa</option>
                      <option value="false">Inactiva</option>
                    </SearchSelect>
                  </label>
                )}
                <div className="form-actions">
                  <AppButton disabled={busy}>Guardar</AppButton>
                  <AppButton
                    className="secondary"
                    type="button"
                    disabled={busy}
                    onClick={close}
                  >
                    Cancelar
                  </AppButton>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
