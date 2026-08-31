export function Modal({ title, children, actions = null }) {
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="modal">
        <h2>{title}</h2>
        {children}
        {actions && <div className="button-row">{actions}</div>}
      </div>
    </div>
  );
}
