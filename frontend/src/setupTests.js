// React needs to know it is running under a test runner so it batches updates
// the way the tests expect.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Each test starts at the home page, because the address bar is shared.
beforeEach(() => {
  window.history.replaceState(null, '', '/');
});
