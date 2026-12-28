/** `contentEditorIds` with this person in it once. */
export const withEditor = (editorIds: string[], userId: string) =>
  editorIds.includes(userId) ? editorIds : [...editorIds, userId];
