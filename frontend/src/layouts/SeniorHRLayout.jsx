import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, IndianRupee, LayoutDashboard, LogOut, Menu, Users, X } from 'lucide-react';
import { useAuthStore } from '../app/store/authStore';
import { initialsOf } from '../modules/senior-hr/seniorHr.api';
import logo from '../assets/logos/logo.webp';
import '../modules/senior-hr/seniorHr.css';

const NAV_ITEMS = [
  { path: '/senior-hr/overview', label: 'Overview', Icon: LayoutDashboard },
  { path: '/senior-hr/employees', label: 'Employees', Icon: Users },
  { path: '/senior-hr/attendance', label: 'Attendance', Icon: CalendarCheck },
  { path: '/senior-hr/payroll', label: 'Payroll', Icon: IndianRupee },
];

export default function SeniorHRLayout() {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const isSuperAdmin = String(user?.role || '').toUpperCase() === 'SUPER_ADMIN';
  const name = user?.full_name || user?.fullName || user?.email || 'Senior HR';
  const title = NAV_ITEMS.find((item) => pathname.startsWith(item.path))?.label || 'Senior HR';

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="shr-root">
      <a className="shr-skip" href="#shr-main">Skip to content</a>
      {menuOpen && <div className="shr-scrim" onClick={() => setMenuOpen(false)} />}

      <aside className={`shr-sidebar${menuOpen ? ' is-open' : ''}`}>
        <div className="shr-brand">
          <img src={logo} alt="GharKaPaisa" />
          <button type="button" className="shr-icon-btn shr-only-small" onClick={() => setMenuOpen(false)} aria-label="Close menu">
            <X size={18} />
          </button>
        </div>
        <p className="shr-brand-sub">Senior HR Command Center</p>

        <nav className="shr-nav" aria-label="Senior HR">
          {NAV_ITEMS.map(({ path, label, Icon }) => (
            <NavLink key={path} to={path} onClick={() => setMenuOpen(false)} className={({ isActive }) => `shr-nav-link${isActive ? ' is-active' : ''}`}>
              <Icon size={18} aria-hidden="true" /> {label}
            </NavLink>
          ))}
        </nav>

        <div className="shr-sidebar-foot">
          {isSuperAdmin && (
            <Link to="/super-admin/overview" className="shr-nav-link"><ArrowLeft size={18} aria-hidden="true" /> Super Admin</Link>
          )}
          <button type="button" className="shr-nav-link" onClick={handleLogout}><LogOut size={18} aria-hidden="true" /> Log out</button>
        </div>
      </aside>

      <div className="shr-body">
        <header className="shr-topbar">
          <button type="button" className="shr-icon-btn shr-only-small" onClick={() => setMenuOpen(true)} aria-label="Open menu" aria-expanded={menuOpen}>
            <Menu size={20} />
          </button>
          <h1>{title}</h1>
          <div className="shr-user">
            <div className="shr-user-text">
              <strong>{name}</strong>
              <span>{isSuperAdmin ? 'Super Admin' : 'Senior HR'}</span>
            </div>
            <span className="shr-avatar" aria-hidden="true">{initialsOf(name)}</span>
          </div>
        </header>
        <main id="shr-main" className="shr-main" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
