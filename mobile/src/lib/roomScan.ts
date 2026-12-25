import { requireOptionalNativeModule } from 'expo';

const native = requireOptionalNativeModule<{ isSupported(): boolean; scan(): Promise<string | null> }>('RoomScan');

/** True only on an iPhone Pro or iPad Pro with a LiDAR sensor. */
export const canScanRooms = () => native?.isSupported() ?? false;
export const scanRoom = () => native!.scan();
