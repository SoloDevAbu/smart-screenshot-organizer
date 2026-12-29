import { useCallback, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { Sheet } from '@/components/sheet';
import { Body, Button } from '@/components/ui';
import { getDatabase } from '@/db/database';
import type { Database, Reader } from '@/db/types';

import {
  addToGroup,
  addToNewGroup,
  listMemberships,
  MAX_NAME_LENGTH,
  moveToCollection,
  NameError,
  removeFromGroup,
  type GroupKind,
  type Membership,
} from './groups';
import { announceChange, useLive } from './use-live';

/** Runs one change at a time, and tells the person when it did not work. */
function useChange() {
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Resolves with whether it worked. */
  const change = async (task: (db: Database) => Promise<unknown>): Promise<boolean> => {
    if (isBusy) return false;
    setIsBusy(true);
    setError(null);
    try {
      await task(await getDatabase());
      announceChange();
      return true;
    } catch (problem) {
      setError(
        problem instanceof NameError
          ? problem.message
          : 'This could not be saved. Check that your phone has free storage.',
      );
      return false;
    } finally {
      setIsBusy(false);
    }
  };
  return { isBusy, error, change };
}

function ErrorText({ children }: { children: string | null }) {
  if (children === null) return null;
  return (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      className="text-base text-red-700 dark:text-red-300"
    >
      {children}
    </Text>
  );
}

function NameField({
  label,
  value,
  onChange,
  onSubmit,
  autoFocus = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  autoFocus?: boolean;
}) {
  return (
    <TextInput
      testID="group-name"
      accessibilityLabel={label}
      placeholder={label}
      placeholderClassName="text-muted dark:text-muted-dark"
      value={value}
      onChangeText={onChange}
      onSubmitEditing={onSubmit}
      autoFocus={autoFocus}
      submitBehavior="submit"
      returnKeyType="done"
      maxLength={MAX_NAME_LENGTH}
      className="min-h-12 flex-1 rounded-xl bg-card px-4 text-base text-ink dark:bg-card-dark dark:text-ink-dark"
    />
  );
}

/** Asks for one name, for a new collection or a new name. */
export function NameSheet({
  title,
  label,
  initial = '',
  onSave,
  onClose,
}: {
  title: string;
  label: string;
  initial?: string;
  onSave: (db: Database, name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const { isBusy, error, change } = useChange();
  const save = async () => {
    if (await change((db) => onSave(db, name))) onClose();
  };
  return (
    <Sheet title={title} closeLabel="Cancel" onClose={onClose}>
      <View className="gap-3">
        <View className="flex-row">
          <NameField
            autoFocus
            label={label}
            value={name}
            onChange={setName}
            onSubmit={() => void save()}
          />
        </View>
        <ErrorText>{error}</ErrorText>
        <Button testID="save-name" label="Save" busy={isBusy} onPress={() => void save()} />
      </View>
    </Sheet>
  );
}

const TITLES = { collection: 'Collections', tag: 'Tags' } as const;
const display = (kind: GroupKind, name: string) => (kind === 'tag' ? `#${name}` : name);

/** Puts screenshots into collections or tags, and takes them out again. */
export function FilingSheet({
  kind,
  ids,
  onClose,
}: {
  kind: GroupKind;
  ids: readonly number[];
  onClose: () => void;
}) {
  const load = useCallback((db: Reader) => listMemberships(db, kind, ids), [kind, ids]);
  const groups = useLive(load);
  const [name, setName] = useState('');
  const { isBusy, error, change } = useChange();

  const isInAll = (group: Membership) => group.count === ids.length;
  const toggle = (group: Membership) =>
    change((db) =>
      isInAll(group)
        ? removeFromGroup(db, kind, group.id, ids)
        : addToGroup(db, kind, group.id, ids),
    );
  const add = async () => {
    if (await change((db) => addToNewGroup(db, kind, name, ids))) setName('');
  };
  return (
    <Sheet
      title={ids.length === 1 ? TITLES[kind] : `${TITLES[kind]} of ${ids.length} screenshots`}
      onClose={onClose}
      footer={
        <View className="gap-2 pt-2">
          <ErrorText>{error}</ErrorText>
          <View className="flex-row gap-2">
            <NameField
              label={`New ${kind}`}
              value={name}
              onChange={setName}
              onSubmit={() => void add()}
            />
            <Button testID="add-group" label="Add" busy={isBusy} onPress={() => void add()} />
          </View>
        </View>
      }
    >
      {groups?.length === 0 ? (
        <Body>{`There are no ${kind}s yet. Add the first one below.`}</Body>
      ) : null}
      {groups?.map((group) => (
        <Pressable
          key={group.id}
          accessibilityRole="checkbox"
          accessibilityLabel={display(kind, group.name)}
          accessibilityState={{
            checked: isInAll(group) ? true : group.count > 0 ? 'mixed' : false,
          }}
          onPress={() => void toggle(group)}
          className="min-h-12 flex-row items-center gap-3 active:opacity-60"
        >
          <View
            className={`h-6 w-6 items-center justify-center rounded-md border-2 border-brand dark:border-brand-dark ${
              isInAll(group) ? 'bg-brand' : ''
            }`}
          >
            <Text
              className={`text-sm font-bold ${isInAll(group) ? 'text-white' : 'text-brand dark:text-brand-dark'}`}
            >
              {isInAll(group) ? '✓' : group.count > 0 ? '–' : ''}
            </Text>
          </View>
          <Text numberOfLines={1} className="shrink text-base text-ink dark:text-ink-dark">
            {display(kind, group.name)}
          </Text>
        </Pressable>
      ))}
    </Sheet>
  );
}

const NO_IDS: readonly number[] = [];
const loadCollections = (db: Reader) => listMemberships(db, 'collection', NO_IDS);

/** Moves screenshots from one collection to another. */
export function MoveSheet({
  from,
  ids,
  onClose,
  onMoved,
}: {
  from: number;
  ids: readonly number[];
  onClose: () => void;
  onMoved: () => void;
}) {
  const others = useLive(loadCollections)?.filter((group) => group.id !== from);
  const { error, change } = useChange();
  const move = async (to: number) => {
    if (await change((db) => moveToCollection(db, from, to, ids))) onMoved();
  };
  return (
    <Sheet title="Move to" closeLabel="Cancel" onClose={onClose}>
      <ErrorText>{error}</ErrorText>
      {others?.length === 0 ? <Body>There is no other collection yet.</Body> : null}
      {others?.map((group) => (
        <Pressable
          key={group.id}
          accessibilityRole="button"
          onPress={() => void move(group.id)}
          className="min-h-12 justify-center active:opacity-60"
        >
          <Text numberOfLines={1} className="text-base text-ink dark:text-ink-dark">
            {group.name}
          </Text>
        </Pressable>
      ))}
    </Sheet>
  );
}
