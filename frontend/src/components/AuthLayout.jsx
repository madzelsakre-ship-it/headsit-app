export default function AuthLayout({ title, subtitle, error, success, onSubmit, children }) {
  return (
    <div style={{ minHeight:'100vh', display:'flex', alignItems:'center', justifyContent:'center', background:'linear-gradient(135deg, #f4fbf8 0%, #eef2f7 100%)', padding:24 }}>
      <form onSubmit={onSubmit} style={{ background:'rgba(255,255,255,0.94)', border:'1px solid rgba(29,158,117,.12)', borderRadius:22, padding:'34px 32px', width:'100%', maxWidth:430, boxShadow:'0 20px 60px rgba(15,36,56,.12)' }}>
        <h1 style={{ fontSize:24, fontWeight:700, margin:'0 0 6px', color:'#23312a' }}>{title}</h1>
        {subtitle && <p style={{ color:'var(--muted)', fontSize:13, margin:'0 0 20px' }}>{subtitle}</p>}
        {error && <div style={{ background:'#FEF2F2', color:'#B91C1C', border:'1px solid #FECACA', borderRadius:10, padding:'9px 12px', marginBottom:14, fontSize:12 }}>{error}</div>}
        {success && <div style={{ background:'#ECFDF5', color:'#166534', border:'1px solid #BBF7D0', borderRadius:10, padding:'9px 12px', marginBottom:14, fontSize:12 }}>{success}</div>}
        {children}
      </form>
    </div>
  )
}
