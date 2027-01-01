// The permissions behind the browser's "Access other devices on your local network" and "Access other
// apps and services on this device" prompts. TypeScript's PermissionName does not list them yet.
const PERMISSION_NAMES = ['local-network', 'loopback-network'] as unknown as PermissionName[];

const statuses = new Map<PermissionName, PermissionStatus>();
const listeners = new Set<() => void>();

const notifyListeners = () => listeners.forEach((listener) => listener());

const watchPermission = async (name: PermissionName) => {
  if (statuses.has(name)) return;
  try {
    const status = await navigator.permissions.query({ name });
    if (statuses.has(name)) return;
    statuses.set(name, status);
    status.addEventListener('change', notifyListeners);
    notifyListeners();
  } catch {
    // Browsers without this permission reject its name, and then nothing was denied.
  }
};

export const subscribeToLocalNetworkPermission = (listener: () => void) => {
  listeners.add(listener);
  PERMISSION_NAMES.forEach(watchPermission);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether the user or the browser denied this site access to other devices. False until a subscriber has asked. */
export const isLocalNetworkPermissionDenied = () => [...statuses.values()].some((status) => status.state === 'denied');
