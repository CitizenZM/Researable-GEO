import type { ReactNode } from 'react';

/** Muted micro-copy for methodology disclaimers and caveats. */
export interface NoteProps {
  children: ReactNode;
  className?: string;
}

export function Note({ children, className }: NoteProps) {
  return (
    <div className={className ? `note ${className}` : 'note'}>{children}</div>
  );
}

export default Note;
