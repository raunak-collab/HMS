
import { motion, useReducedMotion } from "framer-motion";
import { useLocation } from "react-router-dom";


export default function PageTransition({ children }) {
    const location = useLocation();
    const shouldReduceMotion = useReducedMotion();

    return (
        <motion.div
            key={location.pathname}
            initial={
                shouldReduceMotion
                    ? false
                    : {
                        opacity: 0,
                        y: 14,
                        filter: "blur(3px)",
                    }
            }
            animate={{
                opacity: 1,
                y: 0,
                filter: "blur(0px)",
            }}
            transition={{
                duration: shouldReduceMotion ? 0 : 0.38,
                ease: [0.22, 1, 0.36, 1],
            }}
        >
            {children}
        </motion.div>
    );
}
