import React, { useEffect, useState } from 'react';
import { Keyboard, Modal, ModalProps, Platform, View, ViewProps } from 'react-native';

/** Where the open keyboard starts, measured from the top of the window; null while it is closed. */
function useKeyboardTop() {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setTop(e.endCoordinates.screenY));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setTop(null));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return top;
}

export const useKeyboardOpen = () => useKeyboardTop() !== null;

/**
 * Wraps the whole app and ends every page where the keyboard starts, so the scroll views bring the field being typed
 * in above it. New Android versions no longer shrink the window themselves; where one does, nothing extra is added.
 */
export function KeyboardSpace({ children, style }: ViewProps) {
  const top = useKeyboardTop();
  const [height, setHeight] = useState(0);
  const covered = top === null || !height ? 0 : Math.max(0, height - top);
  return (
    <View onLayout={(e) => setHeight(e.nativeEvent.layout.height)} style={[{ flex: 1 }, style, { paddingBottom: covered }]}>
      {children}
    </View>
  );
}

/** A Modal for forms. A modal is its own window, so the KeyboardSpace around the app cannot reach it. */
export function KeyboardModal({ children, ...props }: ModalProps) {
  return (
    <Modal {...props}>
      <KeyboardSpace>{children}</KeyboardSpace>
    </Modal>
  );
}
