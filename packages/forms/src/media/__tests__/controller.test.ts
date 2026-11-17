import { describe, expect, it, vi } from 'vitest';
import { MediaController, isMediaAction } from '../controller';

describe('MediaController', () => {
  it('runs what the stage attached, and says when nothing does it', () => {
    const controller = new MediaController();
    const togglePlay = vi.fn();
    controller.attach({ togglePlay });
    expect(controller.handle('togglePlay')).toBe(true);
    expect(togglePlay).toHaveBeenCalledOnce();
    expect(controller.handle('zoom')).toBe(false);
    expect(controller.handle('undo')).toBe(false);
  });

  it('forgets a stage that went away, but not one that replaced it', () => {
    const controller = new MediaController();
    const first = vi.fn();
    const second = vi.fn();
    const detachFirst = controller.attach({ mute: first });
    controller.attach({ mute: second });
    detachFirst();
    controller.handle('mute');
    expect(second).toHaveBeenCalledOnce();
    expect(first).not.toHaveBeenCalled();
  });

  it('knows which desk actions are about media', () => {
    expect(['togglePlay', 'switch', 'inputs', 'escape'].every(isMediaAction)).toBe(true);
    expect(['undo', 'nextTask', 'answer', 'submit'].some(isMediaAction)).toBe(false);
  });
});
