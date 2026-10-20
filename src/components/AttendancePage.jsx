import MarkPresent from './MarkPresent'
import { AttendancePanel, SheetPanel, useMembers } from './Admin'
import ShareReport from './ShareReport'

export default function AttendancePage({ me }) {
  return (
    <div className="grid grid-2">
      <MarkPresent me={me} />
      {me.isAdmin ? <AdminAttendance me={me} /> : (
        <section className="card">
          <div className="card-title"><span>Reports</span></div>
          <p className="muted small">Team attendance reports are visible to admins, leads and the captain.</p>
        </section>
      )}
    </div>
  )
}

function AdminAttendance({ me }) {
  const [users, error] = useMembers()
  return (
    <>
      <ShareReport users={users} />
      <SheetPanel />
      {error && <p className="error span-all">{error}</p>}
      <div className="span-all"><AttendancePanel me={me} users={users} /></div>
    </>
  )
}
