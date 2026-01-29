import React, { useState, useEffect, useRef } from 'react';

interface DraggableProps {
    children: React.ReactNode;
    defaultPosition?: { x: number; y: number }; // Absolute position (left, top)
    className?: string;
    style?: React.CSSProperties;
    handleClass?: string; // Class name for the drag handle
}

export default function Draggable({
    children,
    defaultPosition = { x: 0, y: 0 },
    className = "",
    style = {},
    handleClass = "drag-handle"
}: DraggableProps) {
    const [position, setPosition] = useState(defaultPosition);
    const [isDragging, setIsDragging] = useState(false);
    const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
    const ref = useRef<HTMLDivElement>(null);

    // Initial position fix?
    // If we want it to be "bottom-left" initially, this component might struggle if we force "top/left".
    // Strategy: We will use style={{ left: position.x, top: position.y }} and 'fixed' or 'absolute'.

    const handleStart = (clientX: number, clientY: number, target: EventTarget | null) => {
        // Only allow dragging from handle
        if (handleClass && !(target as HTMLElement).closest(`.${handleClass}`)) return;

        if (ref.current) {
            const rect = ref.current.getBoundingClientRect();
            setDragOffset({
                x: clientX - rect.left,
                y: clientY - rect.top
            });
            setIsDragging(true);
        }
    };

    const onMouseDown = (e: React.MouseEvent) => {
        handleStart(e.clientX, e.clientY, e.target);
    };

    const onTouchStart = (e: React.TouchEvent) => {
        const touch = e.touches[0];
        handleStart(touch.clientX, touch.clientY, e.target);
    };

    useEffect(() => {
        const handleMove = (clientX: number, clientY: number) => {
            if (!isDragging) return;

            // Calculate new position relative to parent? 
            // If parent is the screen (fixed/absolute w-full h-full), then clientX/Y is fine.
            setPosition({
                x: clientX - dragOffset.x,
                y: clientY - dragOffset.y
            });
        };

        const onMouseMove = (e: MouseEvent) => {
            if (isDragging) {
                e.preventDefault(); // Prevent selection
                handleMove(e.clientX, e.clientY);
            }
        };

        const onTouchMove = (e: TouchEvent) => {
            if (isDragging) {
                e.preventDefault(); // Prevent scrolling
                const touch = e.touches[0];
                handleMove(touch.clientX, touch.clientY);
            }
        };

        const onEnd = () => setIsDragging(false);

        if (isDragging) {
            window.addEventListener('mousemove', onMouseMove, { passive: false });
            window.addEventListener('mouseup', onEnd);
            window.addEventListener('touchmove', onTouchMove, { passive: false });
            window.addEventListener('touchend', onEnd);
        }

        return () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onEnd);
            window.removeEventListener('touchmove', onTouchMove);
            window.removeEventListener('touchend', onEnd);
        };
    }, [isDragging, dragOffset]);

    return (
        <div
            ref={ref}
            className={className}
            style={{
                position: 'fixed', // Use fixed to float over everything reliably
                left: position.x,
                top: position.y,
                touchAction: 'none',
                zIndex: isDragging ? 100 : 50, // Pop up when dragging
                ...style
            }}
            onMouseDown={onMouseDown}
            onTouchStart={onTouchStart}
        >
            {children}
        </div>
    );
}
