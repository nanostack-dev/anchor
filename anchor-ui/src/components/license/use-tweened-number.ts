import { useEffect, useRef, useState } from "react";

const durationMs = 220;

/** Follows `target`, easing towards each new value unless motion is reduced. */
export function useTweenedNumber(target: number): number {
	const [shown, setShown] = useState(target);
	const shownRef = useRef(target);

	useEffect(() => {
		const from = shownRef.current;
		if (from === target) return;
		const show = (value: number) => {
			shownRef.current = value;
			setShown(value);
		};
		if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
			show(target);
			return;
		}
		const start = performance.now();
		let frame = requestAnimationFrame(function step(now) {
			const progress = Math.min(1, Math.max(0, (now - start) / durationMs));
			const eased = 1 - (1 - progress) ** 4;
			show(progress === 1 ? target : from + (target - from) * eased);
			if (progress < 1) frame = requestAnimationFrame(step);
		});
		return () => cancelAnimationFrame(frame);
	}, [target]);

	return shown;
}
