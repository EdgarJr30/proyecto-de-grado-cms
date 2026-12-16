import { ToastContainer } from 'react-toastify';
import { MotionConfig } from 'framer-motion';
import { useTheme } from '../../context/ThemeContext';
import AppRouterContent from './AppRouterContent';
import InstantPageContent from './InstantPageContent';

export default function ThemedAppRoot() {
  const { isDark } = useTheme();

  return (
    <MotionConfig reducedMotion="user">
      <ToastContainer
        position="bottom-right"
        autoClose={3000}
        hideProgressBar={false}
        newestOnTop={false}
        closeOnClick
        pauseOnFocusLoss
        draggable
        pauseOnHover
        theme={isDark ? 'dark' : 'light'}
      />
      <InstantPageContent>
        <AppRouterContent />
      </InstantPageContent>
    </MotionConfig>
  );
}
