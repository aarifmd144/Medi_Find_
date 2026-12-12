import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { Button } from './Button';

export function ThemeToggle({ showLabel = false }) {
  const { isDark, toggleTheme } = useTheme();

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      aria-pressed={isDark}
      style={{ minHeight: '44px', minWidth: showLabel ? undefined : '44px' }}
      leftIcon={isDark ? <Sun size={18} /> : <Moon size={18} />}
    >
      {showLabel ? (isDark ? 'Light mode' : 'Dark mode') : null}
    </Button>
  );
}
