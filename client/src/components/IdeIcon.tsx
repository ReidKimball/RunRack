import { useEffect, useState } from 'react';
import { Code2 } from 'lucide-react';

interface IdeIconProps {
  iconUrl?: string;
  size?: number;
}

export function IdeIcon({ iconUrl, size = 16 }: IdeIconProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [iconUrl]);

  if (!iconUrl || failed) {
    return (
      <Code2
        style={{ width: size, height: size, color: 'var(--accent-cyan)' }}
        className="shrink-0"
      />
    );
  }

  return (
    <img
      src={iconUrl}
      alt=""
      width={size}
      height={size}
      onError={() => setFailed(true)}
      className="shrink-0 object-contain rounded-[3px]"
      style={{ width: size, height: size }}
    />
  );
}
