import { NativeTabs } from 'expo-router/native-tabs';
import { Platform } from 'react-native';

// Every page keeps clear of the iPhone's status bar and tab bar itself. Without this, iOS adds the
// same space again on some tabs, so their titles sit too low. Android's automatic space is right.
const ownInsets = Platform.OS === 'ios';

// Android shows only the open tab's name by itself, and leaves people guessing at the other icons.
// Android icons are small vector files in the native module. `md` would add a whole icon font.
export default function TabLayout() {
  return (
    <NativeTabs labelVisibilityMode="labeled">
      <NativeTabs.Trigger name="index" disableAutomaticContentInsets={ownInsets}>
        <NativeTabs.Trigger.Icon sf="photo.on.rectangle" drawable="ic_tab_library" />
        <NativeTabs.Trigger.Label>Library</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="search" disableAutomaticContentInsets={ownInsets}>
        <NativeTabs.Trigger.Icon sf="magnifyingglass" drawable="ic_tab_search" />
        <NativeTabs.Trigger.Label>Search</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="collections" disableAutomaticContentInsets={ownInsets}>
        <NativeTabs.Trigger.Icon sf="folder" drawable="ic_tab_collections" />
        <NativeTabs.Trigger.Label>Collections</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings" disableAutomaticContentInsets={ownInsets}>
        <NativeTabs.Trigger.Icon sf="gearshape" drawable="ic_tab_settings" />
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
