export default function Logo({ small }) {
  return (
    <div className={`logo ${small ? 'small' : ''}`}>
      <img src="/icons/icon-192.png" alt="" />
      <span>TUR <b>Pitlane</b></span>
    </div>
  )
}
