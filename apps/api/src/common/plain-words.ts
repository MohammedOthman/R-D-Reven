/** `AT_RISK` → `At risk`: a stored state as an English sentence should name it. */
export const inWords = (state: string) =>
  state.charAt(0) + state.slice(1).toLowerCase().replaceAll('_', ' ');
