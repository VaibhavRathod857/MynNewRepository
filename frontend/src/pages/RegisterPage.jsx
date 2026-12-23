import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  AlertCircle,
  ArrowLeft,
  Lock,
  Mail,
  User,
  Hash,
} from 'lucide-react';

const RegisterPage = () => {
  const [name, setName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [course, setCourse] = useState('B.Tech Computer Science');
  const [year, setYear] = useState('1st Year');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { register } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setSubmitting(true);

    try {
      const payload = {
        name,
        email,
        password,
        confirmPassword,
        studentId,
        course,
        year,
      };

      await register(payload);
      navigate('/student/dashboard');
    } catch (err) {
      setError(err.message || 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-main)', width: '100%', overflowX: 'hidden' }}>
      {/* Top Header */}
      <header style={{
        backgroundColor: '#FFFFFF',
        borderBottom: '1px solid var(--border-color)',
        padding: '0.85rem clamp(1rem, 3vw, 2rem)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        width: '100%'
      }}>
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)', fontSize: '0.85rem', fontWeight: '500', minHeight: '44px' }}>
          <ArrowLeft size={16} /> <span className="hide-on-mobile">Back to Portal</span>
        </Link>
        <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{
            width: '32px',
            height: '32px',
            backgroundColor: 'var(--primary)',
            color: '#FFFFFF',
            borderRadius: 'var(--radius-xs)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: '800',
            fontSize: '0.9rem'
          }}>
            H
          </div>
          <span style={{ fontWeight: '700', fontSize: '0.9rem', color: 'var(--primary)', letterSpacing: '0.02em', textTransform: 'uppercase' }}>
            Hostel Portal
          </span>
        </Link>
        <div style={{ width: '44px' }} />
      </header>

      {/* Main Registration Panel */}
      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 'clamp(1.5rem, 4vw, 2.5rem) 1rem' }}>
        <div className="panel-card" style={{ maxWidth: '520px', width: '100%', padding: 'clamp(1.5rem, 4vw, 2.25rem)' }}>
          
          <div style={{ textAlign: 'center', marginBottom: '1.5rem' }}>
            <div className="inst-badge" style={{ marginBottom: '0.65rem' }}>
              Official Student Registration
            </div>
            <h1 className="font-serif" style={{ fontSize: 'clamp(1.5rem, 3.5vw, 1.75rem)', color: 'var(--primary)', marginBottom: '0.35rem', fontWeight: '400' }}>
              Student Hostel Registration
            </h1>
            <p style={{ fontSize: '0.825rem', color: 'var(--text-muted)' }}>
              Create your verified credentials to access campus residential allotment
            </p>
          </div>

          {error && (
            <div className="alert-error" style={{ marginBottom: '1.25rem' }}>
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label">Full Name</label>
              <div style={{ position: 'relative' }}>
                <User size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-light)' }} />
                <input
                  type="text"
                  required
                  placeholder="e.g. John Doe"
                  className="form-input"
                  style={{ paddingLeft: '2.4rem' }}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            </div>

            <>
                <div className="form-group">
                  <label className="form-label">Student ID / Enrollment Number</label>
                  <div style={{ position: 'relative' }}>
                    <Hash size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-light)' }} />
                    <input
                      type="text"
                      required
                      placeholder="e.g. STU2026105"
                      className="form-input"
                      style={{ paddingLeft: '2.4rem' }}
                      value={studentId}
                      onChange={(e) => setStudentId(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid-2col-responsive" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                  <div className="form-group">
                    <label className="form-label">Course / Dept</label>
                    <select
                      className="form-select"
                      value={course}
                      onChange={(e) => setCourse(e.target.value)}
                    >
                      <option value="B.Tech Computer Science">B.Tech CS</option>
                      <option value="B.Tech Information Technology">B.Tech IT</option>
                      <option value="B.Tech Electronics & Comm.">B.Tech ECE</option>
                      <option value="B.Tech Mechanical Eng.">B.Tech ME</option>
                      <option value="B.Tech Civil Eng.">B.Tech CE</option>
                      <option value="MCA Computer Applications">MCA</option>
                      <option value="M.Tech Data Science">M.Tech Data Science</option>
                    </select>
                  </div>

                  <div className="form-group">
                    <label className="form-label">Academic Year</label>
                    <select
                      className="form-select"
                      value={year}
                      onChange={(e) => setYear(e.target.value)}
                    >
                      <option value="1st Year">1st Year</option>
                      <option value="2nd Year">2nd Year</option>
                      <option value="3rd Year">3rd Year</option>
                      <option value="4th Year">4th Year</option>
                    </select>
                  </div>
                </div>
            </>

            <div className="form-group">
              <label className="form-label">Official Campus Email</label>
              <div style={{ position: 'relative' }}>
                <Mail size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-light)' }} />
                <input
                  type="email"
                  required
                  placeholder="student@student.edu"
                  className="form-input"
                  style={{ paddingLeft: '2.4rem' }}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <div className="grid-2col-responsive" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div className="form-group">
                <label className="form-label">Password</label>
                <div style={{ position: 'relative' }}>
                  <Lock size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-light)' }} />
                  <input
                    type="password"
                    required
                    placeholder="Min 8 chars"
                    className="form-input"
                    style={{ paddingLeft: '2.4rem' }}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Confirm Password</label>
                <div style={{ position: 'relative' }}>
                  <Lock size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-light)' }} />
                  <input
                    type="password"
                    required
                    placeholder="Repeat"
                    className="form-input"
                    style={{ paddingLeft: '2.4rem' }}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary"
              style={{ width: '100%', marginTop: '0.75rem', padding: '0.75rem', minHeight: '48px' }}
            >
              {submitting ? 'Registering...' : `Complete Registration`}
            </button>
          </form>

          <div style={{ textAlign: 'center', marginTop: '1.5rem', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
            Already registered with the portal?{' '}
            <Link to="/login?role=student" style={{ color: 'var(--primary)', fontWeight: '600' }}>
              Sign in here
            </Link>
          </div>

        </div>
      </main>
    </div>
  );
};

export default RegisterPage;
