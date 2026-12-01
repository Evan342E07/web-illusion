import { useEffect, useRef } from "react";

type Disposable = { dispose: () => void } | null | undefined;

// 在组件卸载或资源引用变化时安全释放旧 Three.js 资源，避免变长参数直接作为 useEffect 依赖触发警告
export function useDispose(...items: Disposable[]) {
  const activeRef = useRef<Disposable[]>([]);

  useEffect(() => {
    const prev = activeRef.current;
    // 仅释放不再出现在新列表中的旧资源
    for (const oldItem of prev) {
      if (oldItem && !items.includes(oldItem)) {
        oldItem.dispose();
      }
    }
    activeRef.current = items;
  });

  useEffect(() => {
    return () => {
      for (const item of activeRef.current) {
        item?.dispose();
      }
      activeRef.current = [];
    };
  }, []);
}
