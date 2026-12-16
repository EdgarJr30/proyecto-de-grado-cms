import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import DefaultCollage from '../assets/login_img.png';
import AppVersion from '../components/ui/AppVersion';
import { signInWithPassword } from '../utils/auth';
import { recordAuthEvent } from '../services/activityLogService';
import { useBranding } from '../context/BrandingContext';
import { showToastError, showToastSuccess } from '../notifications/toast';
import PasswordInput from '../components/ui/password-input';
import { useAuth } from '../context/AuthContext';
import BrandMark from '../components/ui/BrandMark';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const navigate = useNavigate();
  const { loading, isAuthenticated } = useAuth();

  const { societyName, logoSrc, loginImgSrc } = useBranding();

  const finalCollage = loginImgSrc ?? DefaultCollage;

  const navigateToHome = useCallback(() => {
    const activeElement = document.activeElement;
    if (activeElement instanceof HTMLElement) {
      activeElement.blur();
    }

    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
        window.dispatchEvent(new Event('resize'));
        navigate('/inicio', { replace: true });
      });
    });
  }, [navigate]);

  // Si ya está autenticado, redirige
  useEffect(() => {
    if (!loading && isAuthenticated) {
      navigateToHome();
    }
  }, [loading, isAuthenticated, navigateToHome]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');

    try {
      const { data, error } = await signInWithPassword(email.trim(), password);

      if (error) {
        const msg = error.message?.toLowerCase() || '';
        const finalMessage =
          msg.includes('invalid login credentials')
            ? 'Correo o contraseña incorrectos.'
            : error.message || 'No se pudo iniciar sesión.';
        setError(finalMessage);
        showToastError(finalMessage);
        return;
      }

      if (data.session?.user) {
        void recordAuthEvent('login');
        showToastSuccess('Inicio de sesión exitoso. Bienvenido.');
        navigateToHome();
      }
    } catch (err: unknown) {
      const finalMessage =
        err instanceof Error
          ? err.message
          : 'Error inesperado al iniciar sesión';
      setError(finalMessage);
      showToastError(finalMessage);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex h-[100dvh]">
      <div className="flex flex-1 flex-col justify-center px-4 py-8 sm:py-12 sm:px-6 lg:flex-none lg:px-20 xl:px-24">
        <div className="mx-auto w-full max-w-sm lg:w-96">
          <div>
            <BrandMark
              logoSrc={logoSrc}
              name={societyName}
              className={logoSrc ? 'h-14 max-w-full sm:h-16' : undefined}
            />
            <h1 className="mt-8 text-2xl/9 font-bold tracking-tight text-gray-900">
              Inicia sesión
            </h1>
            <p className="mt-1 text-sm text-gray-500">
              Gestión de mantenimiento, activos e inventario.
            </p>
          </div>

          <div className="mt-8">
            <form onSubmit={handleLogin} className="space-y-6">
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm/6 font-medium text-gray-900"
                >
                  Correo electrónico
                </label>
                <div className="mt-2">
                  <input
                    id="email"
                    name="email"
                    type="email"
                    placeholder="nombre@empresa.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                    className="block w-full rounded-lg bg-white px-3 py-2.5 text-base text-gray-900 outline-1 -outline-offset-1 outline-gray-300 placeholder:text-gray-400 focus:outline-2 focus:-outline-offset-2 focus:outline-blue-600 sm:text-sm/6"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="password"
                  className="block text-sm/6 font-medium text-gray-900"
                >
                  Contraseña
                </label>
                <div className="mt-2">
                  <PasswordInput
                    id="password"
                    name="password"
                    placeholder="Tu contraseña"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="current-password"
                    className="block w-full rounded-lg bg-white px-3 py-2.5 text-base text-gray-900 outline-1 -outline-offset-1 outline-gray-300 placeholder:text-gray-400 focus:outline-2 focus:-outline-offset-2 focus:outline-blue-600 sm:text-sm/6"
                  />
                </div>
              </div>

              <div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full justify-center rounded-lg bg-blue-600 px-3 py-2.5 text-sm/6 font-semibold text-white shadow-xs hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-60"
                >
                  {submitting ? 'Iniciando...' : 'Iniciar sesión'}
                </button>
              </div>

              {error && (
                <p role="alert" className="text-sm text-rose-600">
                  {error}
                </p>
              )}
            </form>

            <p className="mt-10 text-center text-sm/6 text-gray-500">
              Desarrollado por{' '}
              <span className="font-semibold text-blue-600">Mooncode</span>
            </p>
            <AppVersion className="text-center mt-4" />
          </div>
        </div>
      </div>

      <div className="relative hidden w-0 flex-1 lg:block">
        <img
          alt=""
          src={finalCollage}
          aria-hidden="true"
          className="absolute inset-0 size-full object-cover"
        />
      </div>
    </div>
  );
}
