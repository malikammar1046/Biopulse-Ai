import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../features/authentication';
import { useHealthStore } from '../../store/healthStore';
import { FemaleDashboardOverview, MaleDashboardOverview } from '../../components/dashboard';
import { BioPulseColors } from '../../constants/Colors';
import { BioPulseBackground } from '../../components/common/BioPulseBackground';
import { Logo } from '../../components/brand/Logo';

/**
 * SCREEN 12 & 17: BIOPULSE DYNAMIC HOME DASHBOARD
 * - SCREEN 12: Female PCOS Dashboard
 * - SCREEN 17: Male Hypogonadism Dashboard
 * - Unresolved / Incomplete Profile State: Prompts user to select health pathway
 */
export default function MobileDashboardScreen() {
  const router = useRouter();
  const { pathway: authPathway } = useAuth();
  const { pathway: storePathway } = useHealthStore();

  const activePathway = storePathway !== 'unresolved' ? storePathway : authPathway;

  if (activePathway === 'male' || activePathway === 'male_hypogonadism') {
    return <MaleDashboardOverview />;
  }

  if (activePathway === 'female' || activePathway === 'female_pcos') {
    return <FemaleDashboardOverview />;
  }

  return (
    <BioPulseBackground style={styles.container}>
      <View style={styles.card}>
        <Logo size="md" layout="vertical" />
        <View style={styles.iconCircle}>
          <Ionicons name="git-branch-outline" size={32} color={BioPulseColors.primary} />
        </View>
        <Text style={styles.title}>Complete Your Health Profile</Text>
        <Text style={styles.description}>
          Select your personalized clinical pathway to view your health intelligence and screening dashboard.
        </Text>
        <Pressable
          style={styles.selectBtn}
          onPress={() => router.replace('/pathway-selection')}
          accessibilityRole="button"
          accessibilityLabel="Select Health Pathway"
        >
          <Text style={styles.selectBtnText}>Choose Health Pathway</Text>
          <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
        </Pressable>
      </View>
    </BioPulseBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 28,
    width: '100%',
    maxWidth: 400,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 4,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#F0FDFA',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 8,
  },
  description: {
    fontSize: 14,
    color: '#64748B',
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  selectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BioPulseColors.primary,
    paddingVertical: 14,
    paddingHorizontal: 24,
    borderRadius: 12,
    width: '100%',
    gap: 8,
  },
  selectBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
});
