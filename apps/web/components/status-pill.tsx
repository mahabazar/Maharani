import { STATUS_LABEL } from '../lib/format';

/** Order/entity status chip. Status text always comes from the server. */
export function StatusPill({ status }: { status: string }) {
  return <span className={`status-pill status-${status}`}>{STATUS_LABEL[status] ?? status}</span>;
}
