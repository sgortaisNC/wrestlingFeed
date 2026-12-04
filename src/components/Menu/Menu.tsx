"use client";

import Link from "next/link";
import css from './Menu.module.scss';
import { useEffect, useState, useRef } from "react";
import { WrestlerModal } from "@/components/Wrestler/WrestlerModal";
import { usePathname } from "next/navigation";

export const Menu = () => {
    const [matchCount, setMatchCount] = useState<number | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [showScrollHint, setShowScrollHint] = useState(false);
    const menuRef = useRef<HTMLUListElement>(null);
    const pathname = usePathname();

    const [nbWrestlers, setNbWrestlers] = useState<number>(0);


    useEffect(() => {
        const fetchMatchCount = async () => {
            try {
                const response = await fetch('/api/matches/count');
                const data = await response.json();
                setMatchCount(data.count);
            } catch (error) {
                console.error('Erreur lors de la récupération du nombre de matches:', error);
            }
        };
        fetchMatchCount();

        const fetchNbWrestlers = async () => {
            try {
                const response = await fetch('/api/wrestlers/count');
                const data = await response.json();
                setNbWrestlers(data.count);
            } catch (error) {
                console.error('Erreur lors de la récupération du nombre de wrestlers:', error);
            }
        };
        fetchNbWrestlers();
    }, []);

    // Vérifier si le menu est scrollable sur les petits écrans
    useEffect(() => {
        const checkIfScrollable = () => {
            if (menuRef.current) {
                const isScrollable = menuRef.current.scrollWidth > menuRef.current.clientWidth;
                setShowScrollHint(isScrollable);
            }
        };

        // Vérifier au chargement et au redimensionnement
        checkIfScrollable();
        window.addEventListener('resize', checkIfScrollable);
        
        return () => {
            window.removeEventListener('resize', checkIfScrollable);
        };
    }, []);

    const openModal = () => setIsModalOpen(true);
    const closeModal = () => setIsModalOpen(false);

    // Fonction pour déterminer si un lien est actif
    const isActive = (path: string) => {
        return pathname === path;
    };

    return (
        <>
            <nav className={css.menu}>
                <ul ref={menuRef} className={showScrollHint ? css.scrollable : ''}>
                    <li>
                        <Link href={"/"} className={isActive('/') ? css.activeLink : ''}>
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
                                <polyline points="9 22 9 12 15 12 15 22"></polyline>
                            </svg>
                            Home
                        </Link>
                    </li>
                    <li>
                        <Link href={"/ple"} className={isActive('/ple') ? css.activeLink : ''}>
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                                <line x1="16" y1="2" x2="16" y2="6"></line>
                                <line x1="8" y1="2" x2="8" y2="6"></line>
                                <line x1="3" y1="10" x2="21" y2="10"></line>
                            </svg>
                            PLE
                        </Link>
                    </li>
                    <li>
                        <Link href={"/ranking"} className={isActive('/ranking') ? css.activeLink : ''}>
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"></path>
                                <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"></path>
                                <path d="M4 22h16"></path>
                                <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"></path>
                                <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"></path>
                                <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"></path>
                            </svg>
                            Ranking
                        </Link>
                    </li>
                    <li>
                        <Link href={"/correction"} className={isActive('/correction') ? css.activeLink : ''}>
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 20h9"></path>
                                <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path>
                            </svg>
                            Correction {matchCount !== null && `(${matchCount})`}
                        </Link>
                    </li>
                    <li>
                        <Link href={"/wrestlers"} className={isActive('/wrestlers') ? css.activeLink : ''}>
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
                                <circle cx="9" cy="7" r="4"></circle>
                                <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
                                <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
                            </svg>
                            Wrestlers ({nbWrestlers})
                        </Link>
                    </li>
                    <li>
                        <Link href={"/personal-ranking"} className={isActive('/personal-ranking') ? css.activeLink : ''}>
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"></path>
                            </svg>
                            Mon Tournoi
                        </Link>
                    </li>
                    <li>
                        <Link href={"/feuds"} className={isActive('/feuds') ? css.activeLink : ''}>
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="5" cy="6" r="3"></circle>
                                <circle cx="19" cy="6" r="3"></circle>
                                <circle cx="12" cy="19" r="3"></circle>
                                <line x1="7.5" y1="7.5" x2="10.5" y2="16.5"></line>
                                <line x1="16.5" y1="7.5" x2="13.5" y2="16.5"></line>
                                <line x1="8" y1="6" x2="16" y2="6"></line>
                            </svg>
                            Feuds
                        </Link>
                    </li>
                    <li>
                        <a href="#" onClick={openModal}>
                            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="10"></circle>
                                <line x1="12" y1="8" x2="12" y2="16"></line>
                                <line x1="8" y1="12" x2="16" y2="12"></line>
                            </svg>
                            Ajouter
                        </a>
                    </li>
                </ul>
            </nav>
            <WrestlerModal isOpen={isModalOpen} onClose={closeModal} />
        </>
    );
}