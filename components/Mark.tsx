import type { Color, Shape } from "@/lib/types";

const shapes: Record<Shape, React.ReactNode> = {
  bands: <path d="M0 10h64v15H0zM0 39h64v15H0z" />,
  pillar: <path d="M21 0h22v64H21z" />,
  diamond: <path d="M32 7l25 25-25 25L7 32z" />,
  triangle: <path d="M32 9l25 45H7z" />,
  ball: <circle cx="32" cy="32" r="22" />,
  checker: <path d="M0 0h32v32H0zM32 32h32v32H32z" />,
  cross: <path d="M24 8h16v16h16v16H40v16H24V40H8V24h16z" />,
  split: <path d="M0 64L64 0v64z" />,
};

/** The painted board that identifies an event type. */
export function Mark({ shape, color, bare = false }: { shape: Shape; color: Color; bare?: boolean }) {
  return (
    <svg className="mark" data-color={color} viewBox="0 0 64 64" aria-hidden="true">
      {!bare && <rect className="mark-board" width="64" height="64" />}
      <g className="mark-shape">{shapes[shape]}</g>
    </svg>
  );
}

export const Logo = () => (
  <span className="logo"><Mark shape="triangle" color="yellow" />Daymark</span>
);
