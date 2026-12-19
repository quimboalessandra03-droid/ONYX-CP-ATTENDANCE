import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, LoaderCircle, LockKeyhole, Pencil, Plus, ShieldCheck, X } from 'lucide-react';

export const accountRole = user => user.is_superadmin === 1 ? 'Superadmin' : 'Admin';

export function UserManagement({ currentUser, api, setModal, notify, onCurrentUserUpdated }) {
  const [users, setUsers] = useState([]), [error, setError] = useState(''), [editing, setEditing] = useState(null);
  async function refresh() { try { setUsers(await api('/users')); setError(''); } catch (error) { setError(error.message); } }
  useEffect(() => { refresh(); }, []);
  const isSuperadmin = currentUser.is_superadmin === 1;
  return <section className="panel settings-panel user-management">
    <div className="panel-heading"><div><h2><ShieldCheck size={19}/>User accounts</h2><p>{isSuperadmin ? 'Manage your team’s names and reset their passwords.' : 'Admins manage the event. Superadmin manages user account details.'}</p></div><button className="btn outline" onClick={() => setModal({ type: 'user', onSaved: refresh })}><Plus size={16}/>Add user</button></div>
    <div className="settings-body">
      {error && <p className="inline-error" role="alert">{error}</p>}
      {users.map(user => <div key={user.id} className="settings-user account-row">
        <span className="employee-avatar">{user.name.split(' ').map(part => part[0]).slice(0, 2).join('').toUpperCase()}</span>
        <div className="account-details"><strong>{user.name}</strong><span className={`subtle-badge ${user.is_superadmin ? 'superadmin-badge' : ''}`}>{accountRole(user)}{user.id === currentUser.id ? ' · You' : ''}</span></div>
        {isSuperadmin && <button className="btn outline account-edit" aria-label={`Edit account for ${user.name}`} onClick={() => setEditing(user)}><Pencil size={15}/>Edit account</button>}
      </div>)}
      <button className="text-button password-link" onClick={() => setModal({ type: 'password' })}><LockKeyhole size={15}/>Change my password</button>
    </div>
    {editing && <AccountEditor key={editing.id} user={editing} api={api} onClose={() => setEditing(null)} onSaved={async user => {
      if (user.id === currentUser.id) onCurrentUserUpdated(user);
      setEditing(null); await refresh(); notify('User account updated.');
    }}/>}
  </section>;
}

function AccountEditor({ user, api, onClose, onSaved }) {
  const dialog = useRef(), nameInput = useRef();
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState(''), [visible, setVisible] = useState(false);
  useEffect(() => {
    const previous = document.activeElement, element = dialog.current;
    element.showModal(); nameInput.current.focus();
    return () => { element.close(); previous?.focus(); };
  }, []);
  async function submit(event) {
    event.preventDefault(); setError('');
    if (password !== confirmation) { setError('The new passwords do not match.'); return; }
    const name = new FormData(event.currentTarget).get('name');
    setBusy(true);
    try { const result = await api(`/users/${user.id}`, { method: 'PUT', body: { name, ...(password ? { password } : {}) } }); await onSaved(result.user); }
    catch (error) { setError(error.message); setBusy(false); }
  }
  return <dialog ref={dialog} className="modal account-editor" aria-labelledby="account-editor-title" onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <div className="modal-heading"><div><span className="section-kicker">SUPERADMIN · USER ACCOUNTS</span><h2 id="account-editor-title">Edit user account</h2></div><button className="icon-btn" aria-label="Close dialog" disabled={busy} onClick={onClose}><X size={21}/></button></div>
    <form onSubmit={submit}>
      <p className="modal-intro">Update {user.name}’s sign-in name or set a new password.</p>
      {error && <div className="inline-error" role="alert">{error}</div>}
      <label className="field"><span>Name</span><input ref={nameInput} name="name" autoComplete="off" defaultValue={user.name} required maxLength={80} disabled={busy}/></label>
      <div className="form-divider"/>
      <label className="field"><span>New password</span><input name="newPassword" type={visible ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} disabled={busy}/><small>Leave blank to keep the current password.</small></label>
      <label className="field"><span>Confirm new password</span><input name="confirmPassword" type={visible ? 'text' : 'password'} autoComplete="new-password" value={confirmation} onChange={event => setConfirmation(event.target.value)} required={!!password} disabled={busy}/></label>
      <button className="text-button password-visibility" type="button" aria-pressed={visible} disabled={busy} onClick={() => setVisible(value => !value)}>{visible ? <EyeOff size={16}/> : <Eye size={16}/>} {visible ? 'Hide new password' : 'Show new password'}</button>
      <p className="form-hint">A password reset signs this user out of their previous sessions.</p>
      <div className="modal-footer"><button className="btn outline" type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="btn" disabled={busy}>{busy ? <LoaderCircle size={16} className="spin"/> : <ShieldCheck size={16}/>}Save changes</button></div>
    </form>
  </dialog>;
}
