import Workshop from './Workshop'
import MarkPresent from './MarkPresent'
import Checklist from './Checklist'

export default function Home({ me }) {
  return (
    <>
      <Workshop me={me} />
      <MarkPresent me={me} />
      <Checklist me={me} />
    </>
  )
}
