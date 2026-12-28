/** The one place an error from a form or action is shown, so screen readers are told about it. */
export function FormError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-status-alert text-sm">
      {message}
    </p>
  );
}
