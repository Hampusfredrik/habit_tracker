import { useEffect, useState } from 'react';
import { sv } from '../i18n/sv';
import { contactLabel, removeContact, renameContact, useContacts, type Contact } from '../sync/contacts';
import { importContacts } from '../sync/controller';

/** Settings: the people you share with, so their names can be changed or they can be removed from the quick list. */
export function ContactsCard() {
  const contacts = useContacts();
  useEffect(() => {
    void importContacts();
  }, []);
  if (!contacts.length) return null;
  return (
    <div className="card stack">
      <span className="row-label">{sv.contacts.title}</span>
      <span className="hint">{sv.contacts.body}</span>
      <ul className="member-list">
        {contacts.map((c) => <ContactRow key={c.email} c={c} />)}
      </ul>
    </div>
  );
}

function ContactRow({ c }: { c: Contact }) {
  const [name, setName] = useState(c.name);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => setName(c.name), [c.name]);
  const commit = () => {
    if (name.trim() !== c.name) void renameContact(c.email, name);
  };
  return (
    <li className="contact-row">
      <span className="contact-fields">
        <input className="input" type="text" autoComplete="off" value={name} placeholder={sv.contacts.namePlaceholder}
          aria-label={sv.contacts.nameAria(c.email)} onChange={(e) => setName(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        <span className="member-sub">{c.email}</span>
      </span>
      <button type="button" className="text-btn danger" aria-label={sv.contacts.removeAria(contactLabel(c))}
        onClick={() => (confirm ? void removeContact(c.email) : setConfirm(true))} onBlur={() => setConfirm(false)}>
        {confirm ? sv.contacts.confirmRemove : sv.contacts.remove}
      </button>
    </li>
  );
}
