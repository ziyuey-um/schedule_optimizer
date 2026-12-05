import React, { useState } from 'react';
import { Info } from 'lucide-react';

interface InfoTipProps {
  text: string;
}

export const InfoTip: React.FC<InfoTipProps> = ({ text }) => {
  const [open, setOpen] = useState(false);

  return (
    <span
      className="info-tip-wrap"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        className="info-tip-btn"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={text}
        title={text}
      >
        <Info size={13} />
      </button>
      {open && <span className="info-tip-popover">{text}</span>}
    </span>
  );
};
