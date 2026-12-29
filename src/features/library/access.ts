import {
  getPermissionsAsync,
  presentPermissionsPicker,
  requestPermissionsAsync,
  type PermissionResponse,
} from 'expo-media-library';

/**
 * `ask`: the system can still show its question. `off`: only the phone's settings can change it.
 * `some`: the person shares only selected photos.
 */
export type PhotoAccess = 'ask' | 'off' | 'some' | 'all';

function toAccess(response: PermissionResponse): PhotoAccess {
  if (response.granted) return response.accessPrivileges === 'limited' ? 'some' : 'all';
  return response.canAskAgain ? 'ask' : 'off';
}

export const canSeePhotos = (access: PhotoAccess | null) => access !== 'ask' && access !== 'off';

export const getPhotoAccess = async () => toAccess(await getPermissionsAsync(false, ['photo']));

/** Shows the system's own question. */
export const requestPhotoAccess = async () =>
  toAccess(await requestPermissionsAsync(false, ['photo']));

/** Lets people who share only some photos change which ones. */
export const choosePhotos = () => presentPermissionsPicker(['photo']);
