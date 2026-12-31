/** The page's turn: by a message, not a timer, as a browser gives a tab in the background a timer only once a second or less often, and a save there would take minutes. */
export const pageTurn = (): Promise<void> => new Promise((resolve) => {
  const c = new MessageChannel();
  c.port1.onmessage = () => { c.port1.close(); resolve(); };
  c.port2.postMessage(0);
});
