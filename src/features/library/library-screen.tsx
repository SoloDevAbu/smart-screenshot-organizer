import { useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { LinkButton } from '@/components/link-button';
import { Body, Button, Card, Page } from '@/components/ui';
import { getDatabase } from '@/db/database';
import { listScreenshotIds } from '@/db/screenshots';
import { useIndexProgress } from '@/features/indexing/progress';
import { SelectionBar } from '@/features/selection/selection-bar';
import { useSelection } from '@/features/selection/use-selection';

import { canSeePhotos } from './access';
import {
  askForAccess,
  changeSelection,
  getShown,
  loadMore,
  refreshLibrary,
  useLibrary,
} from './library-store';
import { ScreenshotGrid } from './screenshot-grid';

/** Explains the system's question before it appears. */
function AskForAccess() {
  return (
    <Card title="Bring in your screenshots">
      <Body>
        To find your screenshots, this app needs access to your photos. It opens only screenshots.
      </Body>
      <Body>
        Everything stays on this phone. Nothing is uploaded, and there is no account. You can also
        share only some photos and change that at any time.
      </Body>
      <Button testID="ask-for-access" label="Continue" onPress={() => void askForAccess()} />
    </Card>
  );
}

function AccessIsOff() {
  return (
    <Card title="Photo access is off">
      <Body>
        Without it, the app cannot find your screenshots. You can turn it on in the settings of your
        phone, under Photos. Everything stays on this phone.
      </Body>
      <Button label="Open settings" onPress={() => void Linking.openSettings()} />
    </Card>
  );
}

function Header({ onSelect }: { onSelect: () => void }) {
  const access = useLibrary((state) => state.access);
  const hasFailed = useLibrary((state) => state.hasFailed);
  const isEmpty = useLibrary((state) => state.items.length === 0);
  const remaining = useIndexProgress((state) => state.remaining);
  return (
    <View className="gap-4 px-5 pb-2">
      <View className="gap-1">
        <View className="flex-row items-center justify-between">
          <Text
            accessibilityRole="header"
            className="text-3xl font-bold text-ink dark:text-ink-dark"
          >
            Library
          </Text>
          {isEmpty ? null : <LinkButton label="Select" onPress={onSelect} />}
        </View>
        {remaining > 0 ? (
          <Text className="text-sm text-muted dark:text-muted-dark">
            Reading text, {remaining.toLocaleString('en')} to go. You can keep using the app.
          </Text>
        ) : null}
      </View>
      {hasFailed ? (
        <Card title="Could not update your library">
          <Body>Your screenshots are safe. Check that your phone has free storage.</Body>
          <Button label="Try again" onPress={() => void refreshLibrary()} />
        </Card>
      ) : null}
      {access === 'ask' ? <AskForAccess /> : null}
      {access === 'off' ? <AccessIsOff /> : null}
      {access === 'some' ? (
        <Card title="You share only some photos">
          <Body>Only the screenshots among them appear here.</Body>
          <Button label="Choose photos" onPress={() => void changeSelection()} />
        </Card>
      ) : null}
    </View>
  );
}

function Empty() {
  const isReady = useLibrary((state) => state.isReady);
  return (
    <View className="px-5">
      <Card title={isReady ? 'No screenshots yet' : 'Looking for screenshots'}>
        <Body>Your screenshots will appear here, sorted and searchable.</Body>
      </Card>
    </View>
  );
}

export function LibraryScreen() {
  const access = useLibrary((state) => state.access);
  const items = useLibrary((state) => state.items);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const selection = useSelection();

  if (!canSeePhotos(access) && items.length === 0) {
    return <Page title="Library">{access === 'ask' ? <AskForAccess /> : <AccessIsOff />}</Page>;
  }

  const refresh = async () => {
    setIsRefreshing(true);
    await refreshLibrary();
    setIsRefreshing(false);
  };
  return (
    <View className="flex-1 bg-surface dark:bg-surface-dark">
      <ScreenshotGrid
        items={items}
        header={<Header onSelect={() => selection.start()} />}
        empty={<Empty />}
        onEndReached={() => void loadMore()}
        refreshing={isRefreshing}
        onRefresh={() => void refresh()}
        groupByMonth
        selection={selection}
      />
      <SelectionBar
        selection={selection}
        startsAtTop
        listAll={async () => listScreenshotIds(await getDatabase(), getShown())}
      />
    </View>
  );
}
