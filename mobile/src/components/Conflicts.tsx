import { pick, useStore } from '../lib/store';
import { Body, Button, Buttons, H2, Notice } from './ui';

/** Shown wherever items are listed, until the user picks a version of each. */
export function Conflicts() {
  const s = useStore();
  return [...s.items.values()].filter((i) => i.theirs).map((i) => (
    <Notice key={i.id}>
      <H2>{`“${(i.doc as { name?: string }).name ?? 'An item'}” was also changed somewhere else`}</H2>
      <Body>{i.theirs!.deleted ? 'It was deleted there.' : i.deleted ? 'You deleted it on this phone.' : 'This phone shows its own version. Choose which one to keep.'}</Body>
      <Buttons>
        <Button title={i.deleted ? 'Delete it' : "Keep this phone's"} grow onPress={() => pick(i.id, 'mine')} />
        <Button title={i.theirs!.deleted ? 'Delete it' : 'Use the other one'} grow onPress={() => pick(i.id, 'theirs')} />
      </Buttons>
    </Notice>
  ));
}
