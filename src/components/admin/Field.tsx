import { useId } from 'react';
import type { ValidationIssue } from '@/lib/types';

interface Props {
  label: string;
  path: string;
  issues: ValidationIssue[];
  value?: string;
  type?: 'text' | 'textarea' | 'url' | 'time' | 'tel' | 'date';
  onChange?(text: string): void;
}

export function Field({ label, path, value, issues, type = 'text', onChange }: Props) {
  const id = useId();
  const error = issues.find((issue) => issue.path === path || issue.path.startsWith(`${path}[`));
  const props = {
    id,
    name: path,
    value: value ?? '',
    readOnly: !onChange,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange?.(event.target.value),
    'aria-invalid': Boolean(error),
    'aria-describedby': error ? `${id}-error` : undefined,
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {type === 'textarea' ? <textarea {...props} rows={3} /> : <input {...props} type={type} />}
      {error && <p className="error" id={`${id}-error`}>{error.message}</p>}
    </div>
  );
}
