import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import AuthLayout from '../components/AuthLayout' // Supposons que vous créez ce composant
import { supabase } from '../services/supabase'

function RegisterField({ label, name, type = 'text', placeholder, value, onChange }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label
        style={{
          fontSize: 13,
          fontWeight: 600,
          display: 'block',
          marginBottom: 6,
          color: '#23312a',
        }}
      >
        {label}
      </label>
      <input
        name={name}
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required
        autoComplete={
          name === 'email'
            ? 'email'
            : name === 'mot_de_passe'
              ? 'new-password'
              : 'off'
        }
        style={{
          width: '100%',
          padding: '11px 12px',
          borderRadius: 10,
          border: '1px solid var(--border)',
          fontSize: 14,
          background: '#f9fbfa',
          color: 'var(--text)',
          outline: 'none',
          boxShadow: 'inset 0 1px 1px rgba(0,0,0,0.02)',
        }}
      />
    </div>
  )
}

export default function Register() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ nom:'', email:'', mot_de_passe:'', nom_boutique:'' })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const updateField = (field) => (e) => setForm(prev => ({ ...prev, [field]: e.target.value }))

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    setSuccess('')
    if (!supabase) {
      setError('La configuration Supabase est manquante. Renseignez les variables VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY.')
      setLoading(false)
      return
    }
    try {
      const result = await register({
        ...form,
        nom: form.nom.trim(),
        email: form.email.trim().toLowerCase(),
        nom_boutique: form.nom_boutique.trim(),
      })
      if (result?.requires_email_confirmation) {
        setSuccess('Compte créé. Confirmez votre adresse email avant de vous connecter.')
        return
      }
      navigate('/')
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Erreur inscription')
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      title="Créer un compte"
      subtitle="Lancez votre boutique Headsit aujourd'hui"
      error={error}
      success={success}
      onSubmit={handleSubmit}
    >
      <RegisterField label="Nom complet" name="nom" placeholder="Amina Koné" value={form.nom} onChange={updateField('nom')} />
      <RegisterField
        label="Email"
        name="email"
        type="email"
        placeholder="vous@exemple.com"
        value={form.email}
        onChange={updateField('email')}
      />
      <RegisterField
        label="Mot de passe"
        name="mot_de_passe"
        type="password"
        placeholder="Minimum 8 caractères"
        value={form.mot_de_passe}
        onChange={updateField('mot_de_passe')}
      />
      <RegisterField
        label="Nom de votre boutique"
        name="nom_boutique"
        placeholder="Boutique Amina Mode"
        value={form.nom_boutique}
        onChange={updateField('nom_boutique')}
      />
      <button
        type="submit"
        disabled={loading}
        style={{
          width: "100%",
          padding: "12px 14px",
          borderRadius: 10,
          background: "linear-gradient(135deg, var(--accent), #0f8d70)",
          color: "#fff",
          border: "none",
          fontSize: 14,
          fontWeight: 700,
          cursor: loading ? "not-allowed" : "pointer",
          opacity: loading ? 0.7 : 1,
          marginTop: 6,
          boxShadow: "0 10px 24px rgba(29, 158, 117, 0.22)",
        }}
      >
        {loading ? "Création..." : "Créer mon compte"}
      </button>
      <p
        style={{
          textAlign: "center",
          marginTop: 18,
          fontSize: 13,
          color: "var(--muted)",
        }}
      >
        Déjà un compte ?{" "}
        <Link to="/login" style={{ color: "var(--accent)", fontWeight: 700 }}>
          Se connecter
        </Link>
      </p>
    </AuthLayout>
  );
}
