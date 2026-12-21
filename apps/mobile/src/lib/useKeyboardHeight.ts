import { useEffect, useState } from "react";
import { Keyboard, Platform } from "react-native";

/**
 * Altura do teclado enquanto `active` (0 com ele fechado).
 *
 * Um Modal do Android abre em JANELA PROPRIA, que nao herda o `adjustResize`
 * da activity, e KeyboardAvoidingView tambem nao resolve dentro de Modal no
 * Android: o teclado simplesmente cobre o fundo da folha. Medir o teclado e
 * reservar o espaco funciona nas duas plataformas. Usado por InputModal e pelo
 * modal "Nova tarefa".
 */
export function useKeyboardHeight(active: boolean): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (!active) return;
    const show = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow",
      (e) => setHeight(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener(
      Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide",
      () => setHeight(0),
    );
    return () => {
      show.remove();
      hide.remove();
      setHeight(0);
    };
  }, [active]);
  return height;
}
