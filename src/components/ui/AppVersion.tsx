import React from 'react';

interface AppVersionProps {
  version?: string;
  env?: 'PROD' | 'QA' | string;
  className?: string;
}

const AppVersion: React.FC<AppVersionProps> = ({
  version = __APP_VERSION__ || 'unknown',
  env = import.meta.env.VITE_APP_ENV ?? 'PROD',
  className = '',
}) => {
  const normalizedEnv = env.toUpperCase();
  const isQA = normalizedEnv === 'QA';

  return (
    <div
      className={`text-xs text-gray-400 px-3 py-1 border-gray-800 ${className}`}
    >
      <span>
        Versión {version}
        {isQA && <span className="ml-1 font-semibold text-amber-500">QA</span>}
      </span>
    </div>
  );
};

export default AppVersion;
