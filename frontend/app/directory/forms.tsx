'use client';
import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import type { FormState } from './actions';

export function SaveForm({ action, children, submit = 'Save changes', wasActive = false, employee = false }:
  { action: (state: FormState, form: FormData) => Promise<FormState>; children: ReactNode;
    submit?: string; wasActive?: boolean; employee?: boolean }) {
  const [state, dispatch, pending] = useActionState(action, { message: '' });
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.success && submit === 'Create record') form.current?.reset();
  }, [state, submit]);
  function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (wasActive && values.get('active') === 'false' &&
      !window.confirm('Deactivate this record? Its history will be kept.')) return;
    startTransition(() => dispatch(values));
  }
  return <form ref={form} method="post" onSubmit={submitForm} className="record-form">
    <fieldset disabled={pending || (employee && submit === 'Create employee' && state.success)}>
      {children}
      <button type="submit">{pending ? 'Saving…' : submit}</button>
    </fieldset>
    {state.message && <p role={state.success ? 'status' : 'alert'}>{state.message}
      {state.success && state.id && <> <Link href={'/directory/employees/' + state.id}>View employee</Link></>}
    </p>}
  </form>;
}
export function StatusField({ active = true }: { active?: boolean }) {
  return <label>Status<select name="active" defaultValue={String(active)}>
    <option value="true">Active</option><option value="false">Inactive</option>
  </select></label>;
}
